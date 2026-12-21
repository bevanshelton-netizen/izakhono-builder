import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';

const receiver = new URL('../heartbeat-receiver.mjs', import.meta.url);
const secret = crypto.randomBytes(48).toString('hex');
const binding = {
  logicalNodeId: 'NODE01',
  bindingId: 'binding-test-001',
  hostResourceId: 'test-provider-resource-001',
  status: 'APPROVED'
};
const secondBinding = {
  logicalNodeId: 'NODE02',
  bindingId: 'binding-test-002',
  hostResourceId: 'test-provider-resource-002',
  status: 'APPROVED'
};
const secondSecret = crypto.randomBytes(48).toString('hex');
const pendingBinding = { logicalNodeId: 'NODE03', bindingId: 'PENDING_NODE03', hostResourceId: 'REPLACE_WITH_VERIFIED_PROVIDER_RESOURCE_ID', status: 'PENDING' };

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const port = socket.address().port;
      socket.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function heartbeat(overrides = {}) {
  return {
    contract: 'izakhono.node-heartbeat/v1',
    version: 1,
    node: {
      id: 'NODE01',
      hostname: 'node01-test',
      platform: 'linux',
      architecture: 'x64',
      agentRuntime: 'node-v22',
      uptimeSeconds: 123
    },
    health: 'healthy',
    timestamp: new Date().toISOString(),
    capacity: { cpu: 1, memory: 50, disk: 40 },
    runtime: { containerRuntime: 'docker', ready: true },
    checks: {
      nodeReachable: true,
      persistentStorageReady: true,
      containerRuntimeReady: true,
      monitoringOnline: true
    },
    evidence: {},
    ...overrides
  };
}

async function signedPost(base, payload, options = {}) {
  const body = options.rawBody ?? JSON.stringify(payload);
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const nonce = options.nonce ?? crypto.randomBytes(24).toString('hex');
  const nodeId = options.nodeId ?? 'NODE01';
  const bindingId = options.bindingId ?? binding.bindingId;
  const signature = crypto.createHmac('sha256', options.secret ?? secret)
    .update(Buffer.concat([
      Buffer.from(timestamp + '.' + nonce + '.' + nodeId + '.' + bindingId + '.'),
      Buffer.from(body)
    ])).digest('hex');
  return fetch(base + '/v1/heartbeats', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-izakhono-timestamp': timestamp,
      'x-izakhono-nonce': nonce,
      'x-izakhono-signature': options.signature ?? signature,
      'x-izakhono-node-id': nodeId,
      'x-izakhono-binding-id': bindingId
    },
    body
  });
}

test('heartbeat receiver authenticates, gates, rejects replay and audits acceptance', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-heartbeat-'));
  const port = await freePort();
  const bindingsFile = path.join(dir, 'bindings.json');
  const auditFile = path.join(dir, 'audit.jsonl');
  const nonceLedgerFile = path.join(dir, 'nonces.jsonl');
  const keysFile = path.join(dir, 'heartbeat-keys.json');
  fs.writeFileSync(bindingsFile, JSON.stringify({ bindings: [binding, secondBinding, pendingBinding] }));
  fs.writeFileSync(keysFile, JSON.stringify({ keys: { [binding.bindingId]: secret, [secondBinding.bindingId]: secondSecret } }), { mode: 0o600 });
  const receiverEnv = {
      ...process.env,
      IZAKHONO_HEARTBEAT_RECEIVER_HOST: '127.0.0.1',
      IZAKHONO_HEARTBEAT_RECEIVER_PORT: String(port),
      IZAKHONO_HEARTBEAT_HMAC_KEYS_FILE: keysFile,
      IZAKHONO_NODE_BINDINGS_FILE: bindingsFile,
      IZAKHONO_HEARTBEAT_AUDIT_FILE: auditFile,
      IZAKHONO_HEARTBEAT_NONCE_LEDGER_FILE: nonceLedgerFile
  };
  let stderr = '';
  let child = spawn(process.execPath, [receiver.pathname], { env: receiverEnv, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const base = 'http://127.0.0.1:' + port;
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await new Promise(resolve => child.once('exit', resolve));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('receiver exited: ' + stderr);
    try {
      const response = await fetch(base + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, 'receiver did not start: ' + stderr);

  const acceptedPayload = heartbeat();
  const nonce = crypto.randomBytes(24).toString('hex');
  const accepted = await signedPost(base, acceptedPayload, { nonce });
  assert.equal(accepted.status, 202);
  const acceptedBody = await accepted.json();
  assert.equal(acceptedBody.accepted, true);
  assert.equal(acceptedBody.readiness, 'READY');

  const secondPayload = heartbeat({ node: { ...heartbeat().node, id: 'NODE02', hostname: 'node02-test' } });
  fs.chmodSync(keysFile, 0o644);
  const exposedKeyFile = await signedPost(base, secondPayload, { nodeId: 'NODE02', bindingId: secondBinding.bindingId, secret: secondSecret });
  assert.equal(exposedKeyFile.status, 503);
  assert.equal((await exposedKeyFile.json()).error, 'binding_key_unavailable');
  fs.chmodSync(keysFile, 0o600);
  const wrongBindingKey = await signedPost(base, secondPayload, { nodeId: 'NODE02', bindingId: secondBinding.bindingId });
  assert.equal(wrongBindingKey.status, 401);
  assert.equal((await wrongBindingKey.json()).error, 'signature_invalid');
  const correctBindingKey = await signedPost(base, secondPayload, { nodeId: 'NODE02', bindingId: secondBinding.bindingId, secret: secondSecret });
  assert.equal(correctBindingKey.status, 202);
  const pendingPayload = heartbeat({ node: { ...heartbeat().node, id: 'NODE03' } });
  const pending = await signedPost(base, pendingPayload, { nodeId: 'NODE03', bindingId: pendingBinding.bindingId });
  assert.equal(pending.status, 403);
  assert.equal((await pending.json()).error, 'binding_not_approved');

  child.kill('SIGTERM');
  await new Promise(resolve => child.once('exit', resolve));
  stderr = '';
  child = spawn(process.execPath, [receiver.pathname], { env: receiverEnv, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  let restarted = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('receiver restart failed: ' + stderr);
    try {
      const response = await fetch(base + '/healthz');
      if (response.ok) { restarted = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(restarted, true, 'receiver did not restart: ' + stderr);
  const replay = await signedPost(base, acceptedPayload, { nonce });
  assert.equal(replay.status, 401);
  assert.equal((await replay.json()).error, 'request_replayed');

  const invalidSignature = await signedPost(base, heartbeat(), { signature: '0'.repeat(64) });
  assert.equal(invalidSignature.status, 401);
  assert.equal((await invalidSignature.json()).error, 'signature_invalid');

  const stalePayload = heartbeat({ timestamp: new Date(Date.now() - 10 * 60_000).toISOString() });
  const stale = await signedPost(base, stalePayload);
  assert.equal(stale.status, 422);
  assert.match((await stale.json()).error, /stale/);

  const identity = await signedPost(base, heartbeat(), { nodeId: 'NODE02' });
  assert.equal(identity.status, 403);
  assert.equal((await identity.json()).error, 'binding_not_approved');

  const mismatchedPayload = heartbeat({ node: { ...heartbeat().node, id: 'NODE02' } });
  const mismatch = await signedPost(base, mismatchedPayload);
  assert.equal(mismatch.status, 422);
  assert.match((await mismatch.json()).error, /identity mismatch/);

  const audit = fs.readFileSync(auditFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(audit.length, 2);
  assert.equal(audit[0].logicalNodeId, 'NODE01');
  assert.equal(audit[0].hostResourceId, binding.hostResourceId);
  assert.equal(audit[0].readiness, 'READY');
  assert.equal('secret' in audit[0], false);
  const nonceLedger = fs.readFileSync(nonceLedgerFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(nonceLedger.length, 2);
  assert.ok(nonceLedger.some(item => item.nonce === nonce));
});
