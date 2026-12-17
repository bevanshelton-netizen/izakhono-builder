#!/usr/bin/env node
/**
 * IZAKHONO NODE Agent v1
 * Promotion gate for a software node on any approved execution substrate.
 * Credentials are supplied at runtime and never written to source control.
 */
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const REQUIRED = [
  'node-reachable',
  'node-authenticated',
  'container-runtime-ready',
  'persistent-storage-ready',
  'backup-tested',
  'security-gate-passed',
  'monitoring-online'
];
const HEARTBEAT_MAX_AGE_MS = Number(process.env.IZAKHONO_HEARTBEAT_MAX_AGE_MS || 180000);

function commandExists(command) {
  try {
    execFileSync('sh', ['-lc', `command -v ${command}`], { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch { return false; }
}
function storageReady() {
  const directory = process.env.IZAKHONO_NODE_DATA_DIR ||
    process.env.IZAKHONO_NODE_STORAGE_PATH || '/var/lib/izakhono';
  try {
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
    return fs.statSync(directory).isDirectory();
  } catch { return false; }
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  return value;
}
function verifyHeartbeatSignature(payload) {
  const secret = process.env.IZAKHONO_NODE_HEARTBEAT_SECRET || '';
  const supplied = payload?.auth?.signature;
  if (secret.length < 32 || payload?.auth?.algorithm !== 'HMAC-SHA256' ||
      typeof supplied !== 'string' || !/^[a-f0-9]{64}$/.test(supplied)) return false;
  const unsigned = { ...payload };
  delete unsigned.auth;
  const expected = crypto.createHmac('sha256', secret)
    .update(JSON.stringify(canonicalize(unsigned))).digest('hex');
  const actualBuffer = Buffer.from(supplied, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}
function heartbeatEvidence() {
  const file = process.env.IZAKHONO_HEARTBEAT_FILE ||
    `${process.env.IZAKHONO_NODE_STORAGE_PATH || process.cwd()}/node-heartbeat.json`;
  try {
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    const timestamp = Date.parse(payload.timestamp || '');
    const ageMs = Number.isFinite(timestamp) ? Date.now() - timestamp : Infinity;
    const fresh = ageMs >= 0 && ageMs <= HEARTBEAT_MAX_AGE_MS;
    const checks = payload.checks || {};
    const allChecks = checks.nodeReachable === true &&
      checks.persistentStorageReady === true &&
      checks.containerRuntimeReady === true &&
      checks.monitoringOnline === true;
    const healthy = payload.health === 'healthy';
    const authenticated = verifyHeartbeatSignature(payload);
    return {
      file, present: true, fresh, healthy, allChecks, authenticated,
      ageMs: Number.isFinite(ageMs) ? ageMs : null,
      valid: fresh && healthy && allChecks && authenticated
    };
  } catch (error) {
    return { file, present: false, valid: false, reason: error.message };
  }
}
function inspect() {
  const containerRuntime = commandExists('docker') || commandExists('podman');
  const heartbeat = heartbeatEvidence();
  const evidence = [
    { name: 'node-reachable', status: 'passed', detail: 'agent-process-running' },
    { name: 'node-authenticated', status: process.env.IZAKHONO_NODE_AUTH ? 'passed' : 'not-configured', detail: 'runtime-secret-presence-only' },
    { name: 'container-runtime-ready', status: containerRuntime && heartbeat.valid ? 'passed' : 'not-ready', detail: containerRuntime ? 'runtime-detected-and-heartbeat-verified' : 'container-runtime-not-detected' },
    { name: 'persistent-storage-ready', status: storageReady() && heartbeat.valid ? 'passed' : 'not-ready', detail: process.env.IZAKHONO_NODE_DATA_DIR || process.env.IZAKHONO_NODE_STORAGE_PATH || '/var/lib/izakhono' },
    { name: 'backup-tested', status: process.env.IZAKHONO_BACKUP_TESTED === 'true' ? 'passed' : 'not-configured', detail: 'restore-test-attestation-required' },
    { name: 'security-gate-passed', status: process.env.IZAKHONO_SECURITY_GATE === 'passed' ? 'passed' : 'not-configured', detail: 'FORTRESS-attestation-required' },
    { name: 'monitoring-online', status: process.env.IZAKHONO_MONITORING === 'online' && heartbeat.valid ? 'passed' : 'not-configured', detail: heartbeat.valid ? 'fresh-healthy-heartbeat' : 'fresh-complete-heartbeat-required' }
  ];
  const ready = evidence.every(item => item.status === 'passed');
  return {
    contract: 'izakhono.node/v1',
    status: ready ? 'ready' : 'waiting',
    node: { hostname: os.hostname(), platform: process.platform, arch: process.arch, pid: process.pid },
    heartbeat, evidence, requiredEvidence: REQUIRED
  };
}
function promote(request = {}) {
  const report = inspect();
  const missing = report.evidence.filter(item => item.status !== 'passed').map(item => item.name);
  if (missing.length) {
    return {
      contract: 'izakhono.node/v1', status: 'waiting', operation: 'promote',
      reason: 'required-evidence-missing', missing, heartbeat: report.heartbeat,
      requestId: request.requestId || null
    };
  }
  return {
    contract: 'izakhono.node/v1', status: 'ready', operation: 'promote',
    requestId: request.requestId || null, evidence: report.evidence,
    heartbeat: report.heartbeat,
    message: 'Node is eligible for workload-specific promotion; deployment still requires independent workload verification.'
  };
}
function main(input) {
  if (!input || typeof input !== 'object') return { status: 'failed', reason: 'invalid-request' };
  if (input.operation === 'inspect') return inspect();
  if (input.operation === 'promote') return promote(input);
  return { status: 'failed', reason: 'unsupported-operation', supported: ['inspect', 'promote'] };
}
const raw = process.argv[2];
if (!raw) { console.log(JSON.stringify({ status: 'failed', reason: 'request-required' })); process.exit(2); }
try { console.log(JSON.stringify(main(JSON.parse(raw)), null, 2)); }
catch (error) {
  console.log(JSON.stringify({ status: 'failed', reason: 'invalid-json', error: String(error?.message || error) }));
  process.exit(2);
}
