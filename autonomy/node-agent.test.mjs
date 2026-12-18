import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-node-agent-'));
const secret = 'test-only-heartbeat-secret-32-characters-minimum';
const backupKeys = crypto.generateKeyPairSync('ed25519');
const fortressKeys = crypto.generateKeyPairSync('ed25519');
const runtimeKeys = crypto.generateKeyPairSync('ed25519');
const runtimeAuthFile = path.join(temp, 'node-runtime-auth.json');
const attestationsFile = path.join(temp, 'node-attestations.json');
const heartbeatFile = path.join(temp, 'node-heartbeat.json');
const env = {
  ...process.env,
  IZAKHONO_NODE_DATA_DIR: temp,
  IZAKHONO_NODE_STORAGE_PATH: temp,
  IZAKHONO_HEARTBEAT_FILE: heartbeatFile,
  IZAKHONO_NODE_HEARTBEAT_SECRET: secret,
  IZAKHONO_BACKUP_ATTESTATION_PUBLIC_KEY: backupKeys.publicKey.export({ type: 'spki', format: 'pem' }),
  IZAKHONO_FORTRESS_ATTESTATION_PUBLIC_KEY: fortressKeys.publicKey.export({ type: 'spki', format: 'pem' }),
  IZAKHONO_NODE_RUNTIME_AUTH_PUBLIC_KEY: runtimeKeys.publicKey.export({ type: 'spki', format: 'pem' }),
  IZAKHONO_NODE_RUNTIME_AUTH_FILE: runtimeAuthFile,
  IZAKHONO_NODE_RUNTIME_AUTH_CHALLENGE: 'test-runtime-challenge-nonce-001',
  IZAKHONO_NODE_ATTESTATIONS_FILE: attestationsFile,
  IZAKHONO_MONITORING: 'online',
};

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
  assert.ok(report.missing.includes('node-authenticated'));

  assert.equal(report.attestations.backupRestore, 'not-verified');
  assert.equal(report.attestations.fortress, 'not-verified');

  const issuedAt = new Date().toISOString();
  function signClaim(claim, privateKey) {
    const envelope = { contract: 'izakhono.node-attestation/v1', nodeId: 'NODE-AGENT-TEST', issuedAt, claim };
    const signature = crypto.sign(null, Buffer.from(JSON.stringify(canonicalize(envelope))), privateKey).toString('base64');
    return { ...claim, auth: { algorithm: 'Ed25519', signature } };
  }
  const backupRestore = signClaim({
    status: 'passed', verifiedAt: issuedAt, restoreDrillId: 'isolated-restore-test-001'
  }, backupKeys.privateKey);
  const fortress = signClaim({
    status: 'passed', verifiedAt: issuedAt, policyVersion: 'FORTRESS-v1', auditRef: 'fortress-audit-test-001'
  }, fortressKeys.privateKey);
  const runtimeProof = {
    contract: 'izakhono.node-runtime-auth/v1', nodeId: 'NODE-AGENT-TEST',
    issuedAt, nonce: 'test-runtime-challenge-nonce-001'
  };
  runtimeProof.auth = {
    algorithm: 'Ed25519',
    signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalize(runtimeProof))), runtimeKeys.privateKey).toString('base64')
  };
  fs.writeFileSync(runtimeAuthFile, JSON.stringify(runtimeProof));
  fs.writeFileSync(attestationsFile, JSON.stringify({
    contract: 'izakhono.node-attestations/v1', nodeId: 'NODE-AGENT-TEST', issuedAt,
    backupRestore, fortress
  }));
  report = run();
  assert.equal(report.attestations.backupRestore, 'passed');
  assert.equal(report.attestations.fortress, 'passed');
  assert.ok(report.evidence.some(item => item.name === 'backup-tested' && item.status === 'passed'));
  assert.ok(report.evidence.some(item => item.name === 'security-gate-passed' && item.status === 'passed'));
  assert.ok(report.evidence.some(item => item.name === 'node-authenticated' && item.status === 'passed'));
  const malformedProof = { ...runtimeProof, auth: { ...runtimeProof.auth, signature: runtimeProof.auth.signature + '!' } };
  fs.writeFileSync(runtimeAuthFile, JSON.stringify(malformedProof));
  report = run();
  assert.ok(report.missing.includes('node-authenticated'), 'malformed base64 signatures must be rejected');
  fs.writeFileSync(runtimeAuthFile, JSON.stringify(runtimeProof));
  const tamperedProof = { ...runtimeProof, nonce: 'different-runtime-challenge-nonce' };
  tamperedProof.auth = runtimeProof.auth;
  fs.writeFileSync(runtimeAuthFile, JSON.stringify(tamperedProof));
  report = run();
  assert.ok(report.missing.includes('node-authenticated'), 'runtime proof must match the owner-issued challenge exactly');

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
