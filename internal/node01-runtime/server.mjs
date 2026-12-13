import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT || 8090);
const NODE_ID = process.env.NODE_ID || 'NODE01';
const ADMIN_TOKEN = process.env.NODE01_ADMIN_TOKEN || '';
const ALLOWED_PREFIX = process.env.ALLOWED_IMAGE_PREFIX || 'ghcr.io/bevanshelton-netizen/';
const MAX_BODY_BYTES = 65536;
let active = null;

function json(res, code, body) {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
  });
  res.end(JSON.stringify(body));
}

function authorized(req) {
  if (!ADMIN_TOKEN) return false;
  const supplied = req.headers.authorization || '';
  const expected = `Bearer ${ADMIN_TOKEN}`;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function body(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        settled = true;
        const error = new Error('payload_too_large');
        error.statusCode = 413;
        reject(error);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const error = new Error('invalid_json');
        error.statusCode = 400;
        reject(error);
      }
    });
    req.on('error', error => {
      if (!settled) reject(error);
    });
  });
}

function plan(image, name = 'izakhono-super-seo', port = 8097, health = '/health') {
  if (typeof image !== 'string' || !image.startsWith(ALLOWED_PREFIX)) throw new Error('image_not_allowed');
  if (!/^ghcr\\.io\\/[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+$/.test(image)) throw new Error('invalid_image_reference');
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(name)) throw new Error('invalid_container_name');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('invalid_port');
  if (typeof health !== 'string' || !/^\\/(?:[A-Za-z0-9_-]+\\/?)*$/.test(health) || health.includes('..')) throw new Error('invalid_health_path');
  return { node: NODE_ID, image, container: name, port, health, action: 'host-docker-execute', createdAt: new Date().toISOString() };
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return json(res, 200, { ok: true, service: 'izakhono-node01-runtime' });
    }
    if (req.method === 'GET' && req.url === '/status') {
      if (!authorized(req)) return json(res, 401, { ok: false, error: 'unauthorized' });
      return json(res, 200, { ok: true, node: NODE_ID, active });
    }
    if (req.method === 'POST' && req.url === '/deploy') {
      if (!authorized(req)) return json(res, 401, { ok: false, error: 'unauthorized' });
      const input = await body(req);
      const deployment = plan(input.image, input.name, input.port, input.health || '/health');
      active = deployment;
      return json(res, 202, { ok: true, deployment });
    }
    return json(res, 404, { ok: false, error: 'not_found' });
  } catch (error) {
    return json(res, error?.statusCode || 400, { ok: false, error: error?.message || 'runtime_error' });
  }
});

server.listen(PORT, '0.0.0.0', () => console.log(`NODE01 runtime listening on ${PORT}`));
