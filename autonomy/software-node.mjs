#!/usr/bin/env node
/**
 * IZAKHONO SOFTWARE NODE v1
 *
 * Logical node identity is independent of execution substrate.
 * Heartbeats are authenticated with the same HMAC contract enforced by
 * autonomy/node-registry.mjs. Instantiation is not readiness or promotion.
 */
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = process.env.IZAKHONO_NODE_STORAGE_PATH || `${process.cwd()}/.izakhono-node`;
const STATE = `${ROOT}/software-node.json`;
const HEARTBEAT = `${ROOT}/node-heartbeat.json`;

function mkdir() { fs.mkdirSync(ROOT, { recursive: true, mode: 0o750 }); }
function has(command) {
  try {
    execFileSync('sh', ['-lc', `command -v ${command}`], { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch { return false; }
}
function writable(path) {
  try { fs.accessSync(path, fs.constants.R_OK | fs.constants.W_OK); return true; }
  catch { return false; }
}
function write(path, value) {
  const tmp = `${path}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\\n', { mode: 0o640 });
  fs.renameSync(tmp, path);
}
function read(path) {
  try { return JSON.parse(fs.readFileSync(path, 'utf8')); } catch { return null; }
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}
function signHeartbeat(payload) {
  const secret = process.env.IZAKHONO_NODE_HEARTBEAT_SECRET || '';
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('heartbeat-auth-not-configured: IZAKHONO_NODE_HEARTBEAT_SECRET must be at least 32 bytes');
  }
  const signature = crypto.createHmac('sha256', secret)
    .update(JSON.stringify(canonicalize(payload)))
    .digest('hex');
  return { ...payload, auth: { algorithm: 'HMAC-SHA256', signature } };
}

function instantiate(request = {}) {
  mkdir();
  const existing = read(STATE);
  const nodeId = existing?.nodeId || request.nodeId || process.env.IZAKHONO_NODE_ID ||
    `snode-${crypto.randomUUID().slice(0, 12)}`;
  const substrate = request.substrate || process.env.IZAKHONO_NODE_SUBSTRATE || 'software-runtime';
  const state = {
    contract: 'izakhono.software-node/v1',
    nodeId,
    status: 'instantiated',
    substrate,
    hostname: os.hostname(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    capabilities: {
      process: true,
      persistentStorage: writable(ROOT),
      containerRuntime: has('docker') || has('podman'),
      http: true,
      https: true
    },
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  write(STATE, state);
  return state;
}

function heartbeat() {
  const state = read(STATE) || instantiate();
  const checks = {
    nodeReachable: true,
    persistentStorageReady: writable(ROOT),
    containerRuntimeReady: state.capabilities.containerRuntime,
    monitoringOnline: process.env.IZAKHONO_MONITORING === 'online'
  };
  const healthy = Object.values(checks).every(Boolean);
  const payload = {
    contract: 'izakhono.node-heartbeat/v1',
    nodeId: state.nodeId,
    timestamp: new Date().toISOString(),
    health: healthy ? 'healthy' : 'degraded',
    checks
  };
  const authenticated = signHeartbeat(payload);
  write(HEARTBEAT, authenticated);
  return authenticated;
}

function promote(request = {}) {
  const state = read(STATE) || instantiate(request);
  return {
    contract: 'izakhono.software-node/v1',
    status: 'waiting',
    operation: 'promote',
    nodeId: state.nodeId,
    reason: 'production-promotion-requires-node-agent-attestation',
    requiredEvidence: [
      'node-reachable',
      'node-authenticated',
      'container-runtime-ready',
      'persistent-storage-ready',
      'backup-tested',
      'security-gate-passed',
      'monitoring-online'
    ],
    requestId: request.requestId || null
  };
}

function inspect() {
  const state = read(STATE);
  const beat = read(HEARTBEAT);
  return {
    contract: 'izakhono.software-node/v1',
    status: state?.status || 'not-instantiated',
    state,
    heartbeat: beat
  };
}

const input = process.argv[2] ? JSON.parse(process.argv[2]) : { operation: 'inspect' };
const result = input.operation === 'instantiate' ? instantiate(input)
  : input.operation === 'heartbeat' ? heartbeat()
  : input.operation === 'promote' ? promote(input)
  : input.operation === 'inspect' ? inspect()
  : { status: 'failed', reason: 'unsupported-operation', supported: ['instantiate', 'heartbeat', 'promote', 'inspect'] };
console.log(JSON.stringify(result, null, 2));
