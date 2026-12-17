import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-node-agent-'));
const secret = 'test-only-heartbeat-secret-32-characters-minimum';
const heartbeatFile = path.join(temp, 'node-heartbeat.json');
const env = {
  ...process.env,
  IZAKHONO_NODE_DATA_DIR: temp,
  IZAKHONO_NODE_STORAGE_PATH: temp,
  IZAKHONO_HEARTBEAT_FILE: heartbeatFile,
  IZAKHONO_NODE_HEARTBEAT_SECRET: secret,
  IZAKHONO_NODE_AUTH: 'test-node-auth-present',
  IZAKHONO_MONITORING: 'online',
  IZAKHONO_BACKUP_TESTED: 'false',
};
delete env.IZAKHONO_SECURITY_GATE;

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  return value;
}
function run() {
  const result = spawnSync(process.execPath, ['autonomy/node-agent.mjs', JSON.stringify({ operation: 'promote', requestId: 'agent-test' })], {
    cwd: process.cwd(), env, encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
const payload = {
  contract: 'izakhono.node-heartbeat/v1',
  nodeId: 'NODE-AGENT-TEST',
  health: 'healthy',
  status: 'healthy',
  timestamp: new Date().toISOString(),
  checks: {
    nodeReachable: true,
    persistentStorageReady: true,
    containerRuntimeReady: true,
    monitoringOnline: true,
  },
};
try {
  fs.writeFileSync(heartbeatFile, JSON.stringify(payload));
  let report = run();
  assert.equal(report.status, 'waiting');
  assert.equal(report.heartbeat.authenticated, false);

  payload.auth = {
    algorithm: 'HMAC-SHA256',
    signature: crypto.createHmac('sha256', secret).update(JSON.stringify(canonicalize(payload))).digest('hex'),
  };
  fs.writeFileSync(heartbeatFile, JSON.stringify(payload));
  report = run();
  assert.equal(report.status, 'waiting');
  assert.equal(report.heartbeat.authenticated, true);
  assert.ok(report.missing.includes('backup-tested'));
  assert.ok(report.missing.includes('security-gate-passed'));

  const heartbeatRun = spawnSync(process.execPath, ['autonomy/node-heartbeat.mjs', 'check'], {
    cwd: process.cwd(),
    env: { ...env, IZAKHONO_NODE_ID: 'NODE-HEARTBEAT-TEST' },
    encoding: 'utf8'
  });
  assert.equal(heartbeatRun.status, 0, heartbeatRun.stderr);
  const emitted = JSON.parse(heartbeatRun.stdout);
  const unsigned = { ...emitted };
  delete unsigned.auth;
  const expectedSignature = crypto.createHmac('sha256', secret)
    .update(JSON.stringify(canonicalize(unsigned))).digest('hex');
  assert.equal(emitted.auth?.signature, expectedSignature, 'check-mode status must be included in the heartbeat signature');

  console.log('NODE agent requires signed heartbeat, backup attestation and FORTRESS security evidence.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
