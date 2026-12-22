import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-software-node-'));
const secret = 'test-only-heartbeat-secret-with-more-than-32-bytes';
const env = {
  ...process.env,
  IZAKHONO_NODE_STORAGE_PATH: temp,
  IZAKHONO_NODE_ID: 'NODE-TEST',
  IZAKHONO_NODE_HEARTBEAT_SECRET: secret
};
delete env.IZAKHONO_MONITORING;
process.env.IZAKHONO_NODE_REGISTRY_PATH = path.join(temp, 'registry.json');
process.env.IZAKHONO_NODE_STALE_MS = '60000';
process.env.IZAKHONO_NODE_HEARTBEAT_SECRET = secret;
const { recordHeartbeat, getNode } = await import('./node-registry.mjs?software-node-contract-test=1');

function run(input, extraEnv = {}) {
  return spawnSync(process.execPath, ['autonomy/software-node.mjs', JSON.stringify(input)], {
    cwd: process.cwd(), env: { ...env, ...extraEnv }, encoding: 'utf8'
  });
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}

try {
  const createdResult = run({ operation: 'instantiate' });
  assert.equal(createdResult.status, 0, createdResult.stderr);
  const created = JSON.parse(createdResult.stdout);
  assert.equal(created.status, 'instantiated');
  assert.equal(created.nodeId, 'NODE-TEST');

  const missingSecret = run({ operation: 'heartbeat' }, { IZAKHONO_NODE_HEARTBEAT_SECRET: '' });
  assert.notEqual(missingSecret.status, 0);
  assert.match(missingSecret.stderr, /heartbeat-auth-not-configured/);

  const heartbeatResult = run({ operation: 'heartbeat' });
  assert.equal(heartbeatResult.status, 0, heartbeatResult.stderr);
  const heartbeat = JSON.parse(heartbeatResult.stdout);
  assert.equal(heartbeat.health, 'degraded');
  assert.equal(heartbeat.checks.monitoringOnline, false);
  assert.equal(heartbeat.auth.algorithm, 'HMAC-SHA256');

  const { auth, ...payload } = heartbeat;
  const expected = crypto.createHmac('sha256', secret)
    .update(JSON.stringify(canonicalize(payload))).digest('hex');
  assert.equal(auth.signature, expected);
  recordHeartbeat(heartbeat);
  const registered = getNode('NODE-TEST');
  assert.equal(registered.health, 'online');
  assert.equal(registered.status, 'degraded');
  assert.throws(() => recordHeartbeat({ ...heartbeat, auth: { ...auth, signature: '0'.repeat(64) } }), /heartbeat-signature-verification-failed/);

  const inspectedResult = run({ operation: 'inspect' });
  assert.equal(inspectedResult.status, 0, inspectedResult.stderr);
  const inspected = JSON.parse(inspectedResult.stdout);
  assert.equal(inspected.status, 'instantiated');
  assert.equal(inspected.heartbeat.auth.signature, expected);

  const promotionResult = run({ operation: 'promote', requestId: 'test-promotion' });
  assert.equal(promotionResult.status, 0, promotionResult.stderr);
  const promotion = JSON.parse(promotionResult.stdout);
  assert.equal(promotion.status, 'waiting');
  assert.equal(promotion.reason, 'production-promotion-requires-node-agent-attestation');

  console.log('Software NODE identity, authenticated heartbeat and fail-closed promotion tests passed.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
