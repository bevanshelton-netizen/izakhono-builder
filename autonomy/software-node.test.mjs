import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-software-node-'));
const env = { ...process.env, IZAKHONO_NODE_STORAGE_PATH: temp, IZAKHONO_NODE_ID: 'NODE-TEST' };
delete env.IZAKHONO_MONITORING;

function run(script, input, extraEnv = {}) {
  const result = spawnSync(process.execPath, [script, JSON.stringify(input)], {
    cwd: process.cwd(), env: { ...env, ...extraEnv }, encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

try {
  const created = run('autonomy/software-node.mjs', { operation: 'instantiate' });
  assert.equal(created.status, 'instantiated');
  assert.equal(created.nodeId, 'NODE-TEST');

  const heartbeat = run('autonomy/software-node.mjs', { operation: 'heartbeat' });
  assert.equal(heartbeat.health, 'degraded');
  assert.equal(heartbeat.checks.monitoringOnline, false);

  const promotion = run('autonomy/software-node.mjs', { operation: 'promote', requestId: 'test-promotion' });
  assert.equal(promotion.status, 'waiting');
  assert.equal(promotion.reason, 'production-promotion-requires-node-agent-attestation');

  const inspected = run('autonomy/software-node.mjs', { operation: 'inspect' });
  assert.equal(inspected.status, 'instantiated');
  assert.equal(inspected.heartbeat.health, 'degraded');

  console.log('Software NODE identity, heartbeat and fail-closed promotion tests passed.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
