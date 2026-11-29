import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const PORT = Number(process.env.PORT || 8193);
const NODE_ID = process.env.NODE_ID || `node-${crypto.randomUUID()}`;
const REGION = process.env.NODE_REGION || 'za-jhb-01';
const CAPACITY_CLASS = process.env.CAPACITY_CLASS || 'owned';
const MAX_BODY_BYTES = 64 * 1024;

function safeTokenEqual(actual, expected) {
  if (!expected || typeof actual !== 'string') return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(`Bearer ${expected}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('request_too_large'), { statusCode: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('invalid_json'), { statusCode: 400 }); }
}

function send(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(JSON.stringify(payload));
}

export function createNodeAgentServer({ adminToken = '', nodeId = NODE_ID, region = REGION, capacityClass = CAPACITY_CLASS } = {}) {
  const workloads = new Map();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/health') {
      return send(res, 200, { ok: true, engine: 'node-agent', mode: 'registry-only', nodeId });
    }

    // Fail closed: missing configuration is not an open administrative API.
    if (!adminToken) return send(res, 503, { ok: false, error: 'admin_auth_not_configured' });
    if (!safeTokenEqual(req.headers.authorization, adminToken)) {
      return send(res, 401, { ok: false, error: 'unauthorized' });
    }

    if (req.method === 'GET' && url.pathname === '/v1/heartbeat') {
      return send(res, 200, {
        nodeId, region, capacityClass, status: 'registered',
        executionMode: 'registry-only',
        workloads: [...workloads.values()]
      });
    }

    if (req.method === 'POST' && url.pathname === '/v1/workloads') {
      try {
        const input = await readJson(req);
        if (typeof input.workloadId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(input.workloadId)) {
          return send(res, 400, { ok: false, error: 'invalid_workload_id' });
        }
        if (typeof input.image !== 'string' || input.image.length > 512 || !/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]*$/.test(input.image)) {
          return send(res, 400, { ok: false, error: 'invalid_image_reference' });
        }
        const existing = workloads.get(input.workloadId);
        if (existing) {
          if (existing.image !== input.image) return send(res, 409, { ok: false, error: 'workload_id_conflict' });
          return send(res, 200, { ok: true, idempotent: true, workload: existing });
        }
        const workload = {
          workloadId: input.workloadId,
          image: input.image,
          desiredState: input.desiredState === 'stopped' ? 'stopped' : 'running',
          status: 'queued-for-dispatch',
          executionMode: 'registry-only',
          acceptedAt: new Date().toISOString()
        };
        workloads.set(workload.workloadId, workload);
        return send(res, 202, { ok: true, workload });
      } catch (error) {
        return send(res, error.statusCode || 400, { ok: false, error: error.message || 'invalid_request' });
      }
    }

    if (req.method === 'GET' && url.pathname === '/v1/workloads') {
      return send(res, 200, { ok: true, nodeId, executionMode: 'registry-only', workloads: [...workloads.values()] });
    }
    return send(res, 404, { ok: false, error: 'not_found' });
  });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const adminToken = process.env.SUPER_CLOUD_ADMIN_TOKEN || '';
  const server = createNodeAgentServer({ adminToken });
  server.listen(PORT, '0.0.0.0', () => console.log(`node-agent ${NODE_ID} listening on ${PORT}`));
}
