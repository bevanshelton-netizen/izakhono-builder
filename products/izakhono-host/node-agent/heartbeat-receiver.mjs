#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.IZAKHONO_HEARTBEAT_RECEIVER_PORT || 9192);
const HOST = process.env.IZAKHONO_HEARTBEAT_RECEIVER_HOST || '127.0.0.1';
const KEYS_FILE = process.env.IZAKHONO_HEARTBEAT_HMAC_KEYS_FILE || '/etc/izakhono/heartbeat-keys.json';
const BINDINGS_FILE = process.env.IZAKHONO_NODE_BINDINGS_FILE || '/etc/izakhono/node-bindings.json';
const AUDIT_FILE = process.env.IZAKHONO_HEARTBEAT_AUDIT_FILE || '/var/lib/izakhono-node/heartbeat-audit.jsonl';
const NONCE_LEDGER_FILE = process.env.IZAKHONO_HEARTBEAT_NONCE_LEDGER_FILE || '/var/lib/izakhono-node/heartbeat-nonces.jsonl';
const MAX_SKEW_SECONDS = Number(process.env.IZAKHONO_HEARTBEAT_MAX_SKEW_SECONDS || 120);
const MAX_BODY_BYTES = 32768;
const seenNonces = new Map();

function loadNonceLedger() {
  if (!fs.existsSync(NONCE_LEDGER_FILE)) return;
  const lines = fs.readFileSync(NONCE_LEDGER_FILE, 'utf8').split('\n');
  const now = Date.now();
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line);
      if (typeof item.nonce === 'string' && Number.isFinite(item.expiresAt) && item.expiresAt >= now) {
        seenNonces.set(item.nonce, item.expiresAt);
      }
    } catch { throw new Error('nonce ledger contains invalid JSON; refusing startup'); }
  }
}
function persistNonce(nonce, expiresAt) {
  fs.mkdirSync(path.dirname(NONCE_LEDGER_FILE), { recursive: true, mode: 0o750 });
  const fd = fs.openSync(NONCE_LEDGER_FILE, 'a', 0o600);
  try {
    fs.writeSync(fd, JSON.stringify({ nonce, expiresAt }) + '\n');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

function json(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-length': body.length });
  res.end(body);
}
function loadBindings() {
  const parsed = JSON.parse(fs.readFileSync(BINDINGS_FILE, 'utf8'));
  if (!Array.isArray(parsed.bindings)) throw new Error('bindings must be an array');
  const allowedNodeIds = new Set(['NODE01', 'NODE02', 'NODE03', 'NODE04']);
  const result = new Map();
  for (const item of parsed.bindings) {
    if (!item || !allowedNodeIds.has(item.logicalNodeId)) throw new Error('binding has an invalid logical NODE identity');
    if (!['PENDING', 'APPROVED'].includes(item.status)) throw new Error('binding status is invalid');
    if (typeof item.bindingId !== 'string' || !item.bindingId.trim()) throw new Error('binding ID is missing');
    if (item.status === 'APPROVED' && /placeholder|replace[-_ ]?me|example/i.test(item.bindingId)) throw new Error('approved binding ID is a placeholder');
    if (item.status === 'APPROVED' && (typeof item.hostResourceId !== 'string' || !item.hostResourceId.trim() || /placeholder|replace[-_ ]?me|example/i.test(item.hostResourceId))) throw new Error('approved binding host resource ID is missing or a placeholder');
    if (result.has(item.logicalNodeId)) throw new Error('duplicate logical NODE binding');
    result.set(item.logicalNodeId, item);
  }
  return result;
}
function loadKey(bindingId) {
  const keyFileMode = fs.statSync(KEYS_FILE).mode & 0o777;
  if ((keyFileMode & 0o007) !== 0) throw new Error('binding key file permissions must not grant other-user access');
  const parsed = JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8'));
  const key = parsed.keys?.[bindingId];
  if (typeof key !== 'string' || Buffer.byteLength(key) < 32) throw new Error('binding key unavailable');
  return key;
}
function safeEqualHex(actual, expected) {
  if (!/^[a-f0-9]{64}$/i.test(actual || '') || !/^[a-f0-9]{64}$/i.test(expected || '')) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}
function appendAudit(event) {
  fs.mkdirSync(path.dirname(AUDIT_FILE), { recursive: true, mode: 0o750 });
  fs.appendFileSync(AUDIT_FILE, JSON.stringify(event) + '\n', { mode: 0o640 });
}
function validatePayload(payload, binding) {
  if (!payload || payload.contract !== 'izakhono.node-heartbeat/v1') return 'unsupported heartbeat contract';
  if (payload.node?.id !== binding.logicalNodeId) return 'logical node identity mismatch';
  if (!['healthy', 'degraded'].includes(payload.health)) return 'invalid health state';
  if (!payload.node?.hostname || !payload.node?.architecture || !payload.node?.platform || !payload.node?.agentRuntime) return 'incomplete runtime identity';
  if (!Number.isInteger(payload.node?.uptimeSeconds) || payload.node.uptimeSeconds < 0) return 'invalid node uptime';
  if (!payload.runtime || typeof payload.runtime.ready !== 'boolean' || typeof payload.runtime.containerRuntime !== 'string') return 'invalid runtime status';
  const requiredChecks = ['nodeReachable', 'persistentStorageReady', 'containerRuntimeReady', 'monitoringOnline'];
  if (!payload.checks || requiredChecks.some(key => typeof payload.checks[key] !== 'boolean')) return 'invalid health checks';
  if (typeof payload.timestamp !== 'string' || !Number.isFinite(Date.parse(payload.timestamp))) return 'invalid observed timestamp';
  if (Math.abs(Date.now() - Date.parse(payload.timestamp)) / 1000 > MAX_SKEW_SECONDS) return 'stale heartbeat payload';
  if (!binding.hostResourceId || typeof binding.hostResourceId !== 'string') return 'binding has no verified host resource ID';
  return null;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/healthz') return json(res, 200, { ok: true, service: 'izakhono-node-heartbeat-receiver' });
  if (req.method !== 'POST' || req.url !== '/v1/heartbeats') return json(res, 404, { error: 'not_found' });

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return json(res, 413, { error: 'body_too_large' });
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const timestamp = req.headers['x-izakhono-timestamp'];
  const nonce = req.headers['x-izakhono-nonce'];
  const signature = req.headers['x-izakhono-signature'];
  const nodeId = req.headers['x-izakhono-node-id'];
  const bindingId = req.headers['x-izakhono-binding-id'];
  const stamp = Number(timestamp);

  if (!Number.isInteger(stamp) || Math.abs(Date.now() / 1000 - stamp) > MAX_SKEW_SECONDS) return json(res, 401, { error: 'request_timestamp_invalid' });
  if (typeof nonce !== 'string' || !/^[a-f0-9]{32,128}$/i.test(nonce)) return json(res, 401, { error: 'request_nonce_invalid' });
  for (const [key, expiry] of seenNonces) if (expiry < Date.now()) seenNonces.delete(key);
  if (seenNonces.has(nonce)) return json(res, 401, { error: 'request_replayed' });

  let bindings;
  try { bindings = loadBindings(); } catch { return json(res, 503, { error: 'binding_registry_unavailable' }); }
  const binding = bindings.get(nodeId);
  if (!binding || binding.status !== 'APPROVED' || binding.bindingId !== bindingId) return json(res, 403, { error: 'binding_not_approved' });
  let key;
  try { key = loadKey(bindingId); } catch { return json(res, 503, { error: 'binding_key_unavailable' }); }
  const expected = crypto.createHmac('sha256', key).update(Buffer.concat([Buffer.from(timestamp + '.' + nonce + '.' + nodeId + '.' + bindingId + '.'), body])).digest('hex');
  if (!safeEqualHex(signature, expected)) return json(res, 401, { error: 'signature_invalid' });

  let payload;
  try { payload = JSON.parse(body.toString('utf8')); } catch { return json(res, 400, { error: 'invalid_json' }); }
  const problem = validatePayload(payload, binding);
  if (problem) return json(res, 422, { error: problem });

  const nonceExpiry = Date.now() + MAX_SKEW_SECONDS * 1000;
  try { persistNonce(nonce, nonceExpiry); } catch { return json(res, 503, { error: 'nonce_ledger_write_failed' }); }
  seenNonces.set(nonce, nonceExpiry);
  const requiredChecks = ['nodeReachable', 'persistentStorageReady', 'containerRuntimeReady', 'monitoringOnline'];
  const readiness = payload.health === 'healthy' && payload.runtime.ready && requiredChecks.every(key => payload.checks[key] === true) ? 'READY' : 'NOT_READY';
  const event = {
    schema: 'izakhono.node-heartbeat-acceptance/v1',
    acceptedAt: new Date().toISOString(),
    logicalNodeId: binding.logicalNodeId,
    bindingId: binding.bindingId,
    hostResourceId: binding.hostResourceId,
    reportedHostname: payload.node.hostname,
    releaseId: payload.releaseId || null,
    health: payload.health,
    readiness,
    checks: payload.checks,
    payloadSha256: crypto.createHash('sha256').update(body).digest('hex'),
    receiver: os.hostname()
  };
  try { appendAudit(event); } catch { return json(res, 500, { error: 'audit_write_failed' }); }
  return json(res, 202, { accepted: true, logicalNodeId: binding.logicalNodeId, bindingId: binding.bindingId, readiness, acceptedAt: event.acceptedAt, payloadSha256: event.payloadSha256 });
});

try { loadNonceLedger(); } catch (error) {
  process.stderr.write(`IZAKHONO heartbeat receiver refused startup: ${error.message}\n`);
  process.exit(1);
}
server.listen(PORT, HOST, () => process.stdout.write(`IZAKHONO heartbeat receiver listening on ${HOST}:${PORT}\n`));
