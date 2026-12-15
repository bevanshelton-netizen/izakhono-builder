import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const root = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
const receiverPath = path.join(root, 'heartbeat-receiver.mjs');
const secret = 'test-only-secret-that-is-at-least-32-bytes-long';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-heartbeat-'));
const bindingsPath = path.join(temp, 'bindings.json');
const auditPath = path.join(temp, 'audit.jsonl');
const keysPath = path.join(temp, 'keys.json');
const nonceLedgerPath = path.join(temp, 'nonces.jsonl');
let port;
let child;
let baseUrl;

const approvedBinding = {
  logicalNodeId: 'NODE01',
  bindingId: 'binding-test-001',
  hostResourceId: 'test-provider-resource-001',
  status: 'APPROVED'
};
const validPayload = () => ({
  contract: 'izakhono.node-heartbeat/v1',
  version: '1.1.0',
  node: {
    id: 'NODE01', hostname: 'test-node', platform: 'linux',
    architecture: 'x64', agentRuntime: 'v22', uptimeSeconds: 100
  },
  health: 'healthy',
  timestamp: new Date().toISOString(),
  capacity: {},
  runtime: { containerRuntime: 'docker', docker: true, podman: false, ready: true },
  checks: {
    nodeReachable: true, persistentStorageReady: true,
    containerRuntimeReady: true, monitoringOnline: true
  }
});

async function freePort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}
function signedRequest(payload, { nonce = crypto.randomBytes(24).toString('hex'), signatureOverride, nodeId = 'NODE01', bindingId = approvedBinding.bindingId } = {}) {
  const body = Buffer.from(JSON.stringify(payload));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(timestamp + '.' + nonce + '.' + nodeId + '.' + bindingId + '.'), body])).digest('hex');
  return fetch(baseUrl + '/v1/heartbeats', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-izakhono-timestamp': timestamp,
      'x-izakhono-nonce': nonce,
      'x-izakhono-signature': signatureOverride || signature,
      'x-izakhono-node-id': nodeId,
      'x-izakhono-binding-id': bindingId
    },
    body
  });
}

before(async () => {
  port = await freePort();
  baseUrl = 'http://127.0.0.1:' + port;
  fs.writeFileSync(bindingsPath, JSON.stringify({ schema: 'izakhono.node-bindings/v1', bindings: [approvedBinding] }));
  fs.writeFileSync(keysPath, JSON.stringify({ keys: { [approvedBinding.bindingId]: secret } }), { mode: 0o600 });
  child = spawn(process.execPath, [receiverPath], {
    env: {
      ...process.env,
      IZAKHONO_HEARTBEAT_RECEIVER_HOST: '127.0.0.1',
      IZAKHONO_HEARTBEAT_RECEIVER_PORT: String(port),
      IZAKHONO_HEARTBEAT_HMAC_KEYS_FILE: keysPath,
      IZAKHONO_NODE_BINDINGS_FILE: bindingsPath,
      IZAKHONO_HEARTBEAT_AUDIT_FILE: auditPath,
      IZAKHONO_HEARTBEAT_NONCE_LEDGER_FILE: nonceLedgerPath
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Receiver exited: ' + output);
    try {
      const response = await fetch(baseUrl + '/healthz');
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Receiver did not become ready: ' + output);
});

after(async () => {
  if (child && child.exitCode === null) child.kill('SIGTERM');
  if (child) await Promise.race([once(child, 'exit'), new Promise(resolve => setTimeout(resolve, 1000))]);
  fs.rmSync(temp, { recursive: true, force: true });
});

test('health endpoint reports receiver availability', async () => {
  const response = await fetch(baseUrl + '/healthz');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});

test('accepts a valid signed heartbeat and writes an audit record', async () => {
  const response = await signedRequest(validPayload());
  assert.equal(response.status, 202);
  const acknowledgement = await response.json();
  assert.equal(acknowledgement.accepted, true);
  assert.equal(acknowledgement.readiness, 'READY');
  const lines = fs.readFileSync(auditPath, 'utf8').trim().split('\n');
  const event = JSON.parse(lines.at(-1));
  assert.equal(event.logicalNodeId, 'NODE01');
  assert.equal(event.hostResourceId, approvedBinding.hostResourceId);
  assert.equal(event.readiness, 'READY');
  assert.match(event.payloadSha256, /^[a-f0-9]{64}$/);
});

test('rejects a replayed nonce', async () => {
  const nonce = crypto.randomBytes(24).toString('hex');
  assert.equal((await signedRequest(validPayload(), { nonce })).status, 202);
  const replay = await signedRequest(validPayload(), { nonce });
  assert.equal(replay.status, 401);
  assert.equal((await replay.json()).error, 'request_replayed');
});

test('rejects an invalid signature', async () => {
  const response = await signedRequest(validPayload(), { signatureOverride: '0'.repeat(64) });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, 'signature_invalid');
});

test('rejects an unapproved or mismatched binding', async () => {
  const response = await signedRequest(validPayload(), { bindingId: 'not-the-approved-binding' });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'binding_not_approved');
});

test('rejects stale heartbeat payloads', async () => {
  const payload = validPayload();
  payload.timestamp = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const response = await signedRequest(payload);
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error, 'stale heartbeat payload');
});

test('accepts a degraded heartbeat as NOT_READY, not READY', async () => {
  const payload = validPayload();
  payload.health = 'degraded';
  payload.checks.persistentStorageReady = false;
  const response = await signedRequest(payload);
  assert.equal(response.status, 202);
  assert.equal((await response.json()).readiness, 'NOT_READY');
});
