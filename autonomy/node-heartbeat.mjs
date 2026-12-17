import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const VERSION = '1.2.0';
const nodeId = process.env.IZAKHONO_NODE_ID || os.hostname();
const storagePath = process.env.IZAKHONO_NODE_STORAGE_PATH || process.cwd();
const heartbeatFile = process.env.IZAKHONO_HEARTBEAT_FILE || path.join(storagePath, 'node-heartbeat.json');

function commandAvailable(command) {
  try {
    execFileSync(command, ['--version'], { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch { return false; }
}
function diskStats(target) {
  try {
    const stat = fs.statfsSync(target);
    const total = Number(stat.blocks) * Number(stat.bsize);
    const free = Number(stat.bavail) * Number(stat.bsize);
    return { totalBytes: total, freeBytes: free, available: true };
  } catch (error) {
    return { totalBytes: null, freeBytes: null, available: false, error: error.message };
  }
}
function runtime() {
  const docker = commandAvailable('docker');
  const podman = commandAvailable('podman');
  return { containerRuntime: docker ? 'docker' : podman ? 'podman' : 'none', docker, podman, ready: docker || podman };
}
export function collectHeartbeat() {
  const memoryTotal = os.totalmem();
  const memoryFree = os.freemem();
  const disk = diskStats(storagePath);
  const container = runtime();
  const checks = {
    nodeReachable: true,
    persistentStorageReady: disk.available,
    containerRuntimeReady: container.ready,
    monitoringOnline: process.env.IZAKHONO_MONITORING === 'online'
  };
  const healthy = Object.values(checks).every(value => value === true);
  return {
    contract: 'izakhono.node-heartbeat/v1',
    version: VERSION,
    node: {
      id: nodeId, hostname: os.hostname(), platform: process.platform,
      architecture: process.arch, agentRuntime: process.version,
      uptimeSeconds: Math.floor(os.uptime())
    },
    nodeId,
    health: healthy ? 'healthy' : 'degraded',
    status: healthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    capacity: {
      cpuCount: os.cpus().length, loadAverage: os.loadavg(),
      memoryTotalBytes: memoryTotal, memoryFreeBytes: memoryFree,
      memoryUsedPercent: Number(((1 - memoryFree / memoryTotal) * 100).toFixed(2)),
      storagePath, storage: disk
    },
    runtime: container,
    checks
  };
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}
function authenticate(payload) {
  const secret = process.env.IZAKHONO_NODE_HEARTBEAT_SECRET || '';
  if (secret.length < 32) return null;
  const signature = crypto.createHmac('sha256', secret)
    .update(JSON.stringify(canonicalize(payload)))
    .digest('hex');
  return { algorithm: 'HMAC-SHA256', signature };
}
function persistHeartbeat(payload) {
  const directory = path.dirname(heartbeatFile);
  fs.mkdirSync(directory, { recursive: true, mode: 0o750 });
  const temporary = `${heartbeatFile}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, JSON.stringify(payload, null, 2) + '\\n', { mode: 0o640 });
  fs.renameSync(temporary, heartbeatFile);
  return heartbeatFile;
}
function main() {
  const mode = process.argv[2] || 'heartbeat';
  if (!['heartbeat', 'check'].includes(mode)) {
    process.stdout.write(JSON.stringify({ status: 'failed', reason: `unsupported-mode:${mode}` }) + '\\n');
    process.exitCode = 2;
    return;
  }
  const payload = collectHeartbeat();
  payload.evidence = { heartbeatFile, persisted: true };
  const auth = authenticate(payload);
  if (auth) payload.auth = auth;
  persistHeartbeat(payload);
  if (mode === 'check') payload.status = payload.health === 'healthy' ? 'ready' : 'degraded';
  process.stdout.write(JSON.stringify(payload) + '\\n');
}
main();
