import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createOciRuntime } from './oci-runtime.mjs';
import { readCgroupV2Limits, deriveCgroupCpuRates } from './cgroup-v2.mjs';

const PORT = Number(process.env.PORT || 8193);
const HOST = process.env.HOST || '127.0.0.1';
const NODE_ID = process.env.NODE_ID || 'NODE01';
const REGION = process.env.NODE_REGION || 'za-jhb-01';
const CAPACITY_CLASS = process.env.CAPACITY_CLASS || 'owned';
const MAX_BODY_BYTES = 64 * 1024;

async function sampleCapacity(dataDir, getCgroupLimits = readCgroupV2Limits) {
  const cpuCount = Math.max(1, typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length);
  const [load1] = os.loadavg();
  const cgroup = await getCgroupLimits();
  const effectiveCpuCores = Math.min(cpuCount, cgroup?.cpuQuotaCores ?? cpuCount);
  const totalMemoryBytes = Math.min(os.totalmem(), cgroup?.memoryLimitBytes ?? os.totalmem());
  const cgroupMemoryAvailable = cgroup?.memoryLimitBytes == null ? os.freemem() : Math.max(0, cgroup.memoryLimitBytes - cgroup.memoryCurrentBytes);
  const freeMemoryBytes = Math.min(os.freemem(), cgroupMemoryAvailable);
  const disk = await fs.statfs(dataDir);
  const diskTotalBytes = disk.blocks * disk.bsize;
  const diskAvailableBytes = disk.bavail * disk.bsize;
  return {
    scope: 'agent-visible-os', sampledAt: new Date().toISOString(), cpuCount, effectiveCpuCores,
    loadScope: 'host-load-average',
    load1: Number.isFinite(load1) ? load1 : 0,
    loadPerCpu: (Number.isFinite(load1) ? load1 : 0) / effectiveCpuCores,
    totalMemoryBytes, freeMemoryBytes,
    containerLimits: cgroup || { scope: 'cgroup-v2-not-detected', cpuQuotaCores: null, memoryLimitBytes: null, memoryCurrentBytes: null },
    memoryAvailablePercent: totalMemoryBytes > 0 ? (freeMemoryBytes / totalMemoryBytes) * 100 : 0,
    diskTotalBytes, diskAvailableBytes,
    diskAvailablePercent: diskTotalBytes > 0 ? (diskAvailableBytes / diskTotalBytes) * 100 : 0
  };
}

function safeTokenEqual(actual, expected) {
  if (!expected || typeof actual !== 'string') return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(`Bearer ${expected}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('request_too_large'), { statusCode: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('invalid_json'), { statusCode: 400 }); }
}

function send(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(JSON.stringify(payload));
}

export function createNodeAgentServer({
  adminToken = '', nodeId = NODE_ID, region = REGION,
  capacityClass = CAPACITY_CLASS, ociRuntime = null, getCapacity = null,
  getCgroupLimits = readCgroupV2Limits,
  dataDir = process.env.DATA_DIR || '/var/lib/node-agent'
} = {}) {
  let previousCgroupCpuSample = null;
  const capacityProvider = getCapacity || (async () => {
    const capacity = await sampleCapacity(dataDir, getCgroupLimits);
    const limits = capacity.containerLimits;
    let containerCpu = null;
    if (limits?.scope === 'cgroup-v2' && Number.isSafeInteger(limits.cpuUsageUsec)) {
      const current = { ...limits, sampledAt: capacity.sampledAt };
      containerCpu = deriveCgroupCpuRates(previousCgroupCpuSample, current);
      previousCgroupCpuSample = current;
    } else {
      previousCgroupCpuSample = null;
    }
    return { ...capacity, containerCpuInterval: containerCpu };
  });
  const workloads = new Map();
  let stateLoaded = false;
  let writeQueue = Promise.resolve();

  async function loadState() {
    if (stateLoaded) return;
    await fs.mkdir(dataDir, { recursive: true });
    try {
      const stored = JSON.parse(await fs.readFile(path.join(dataDir, 'workloads.json'), 'utf8'));
      if (Array.isArray(stored)) {
        for (const item of stored) {
          if (item && typeof item.workloadId === 'string' && typeof item.image === 'string') {
            workloads.set(item.workloadId, item);
          }
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw Object.assign(new Error('workload_state_unavailable'), { publicCode: 'workload_state_unavailable', statusCode: 503 });
    }
    if (ociRuntime) {
      for (const workload of workloads.values()) {
        const actual = await ociRuntime.inspect(workload.workloadId, workload.image);
        workload.status = actual?.status || 'not-found';
        if (actual?.containerId) workload.containerId = actual.containerId;
        if (actual?.containerName) workload.containerName = actual.containerName;
      }
      await persistState();
    }
    stateLoaded = true;
  }

  function persistState() {
    const snapshot = JSON.stringify([...workloads.values()]);
    writeQueue = writeQueue.then(async () => {
      const target = path.join(dataDir, 'workloads.json');
      const temporary = path.join(dataDir, `.workloads.${process.pid}.tmp`);
      await fs.writeFile(temporary, snapshot, { mode: 0o600 });
      await fs.rename(temporary, target);
    });
    return writeQueue;
  }
  const executionMode = ociRuntime ? 'oci-docker' : 'registry-only';
  let lastHeartbeatAt = Date.now();
  const heartbeatTimer = setInterval(() => { lastHeartbeatAt = Date.now(); }, 10_000);
  heartbeatTimer.unref();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/health') {
      return send(res, 200, { ok: true, engine: 'node-agent', mode: executionMode, nodeId });
    }

    if (req.method === 'GET' && url.pathname === '/ready') {
      const checks = { adminAuthConfigured: Boolean(adminToken), workloadState: false, capacitySample: false };
      if (!checks.adminAuthConfigured) return send(res, 503, { ok: false, status: 'not-ready', checks });
      try {
        await loadState();
        checks.workloadState = stateLoaded;
        const capacity = await capacityProvider();
        const sampledAt = Date.parse(capacity?.sampledAt);
        const sampleAge = Date.now() - sampledAt;
        checks.capacitySample = capacity?.scope === 'agent-visible-os' &&
          Number.isInteger(capacity.cpuCount) && capacity.cpuCount > 0 &&
          Number.isFinite(capacity.effectiveCpuCores) && capacity.effectiveCpuCores > 0 && capacity.effectiveCpuCores <= capacity.cpuCount &&
          Number.isFinite(capacity.totalMemoryBytes) && capacity.totalMemoryBytes > 0 &&
          Number.isFinite(capacity.freeMemoryBytes) && capacity.freeMemoryBytes >= 0 &&
          capacity.freeMemoryBytes <= capacity.totalMemoryBytes &&
          Number.isFinite(capacity.diskTotalBytes) && capacity.diskTotalBytes > 0 &&
          Number.isFinite(capacity.diskAvailableBytes) && capacity.diskAvailableBytes >= 0 &&
          capacity.diskAvailableBytes <= capacity.diskTotalBytes &&
          Number.isFinite(capacity.diskAvailablePercent) && capacity.diskAvailablePercent >= 0 &&
          capacity.diskAvailablePercent <= 100 &&
          Math.abs(capacity.diskAvailablePercent - capacity.diskAvailableBytes / capacity.diskTotalBytes * 100) < 1 &&
          Number.isFinite(sampledAt) && sampleAge >= -5_000 && sampleAge <= 30_000;
      } catch {}
      const ready = Object.values(checks).every(Boolean);
      return send(res, ready ? 200 : 503, {
        ok: ready, status: ready ? 'ready' : 'not-ready', nodeId, executionMode, checks
      });
    }

    try { await loadState(); }
    catch { return send(res, 503, { ok: false, error: 'workload_state_unavailable' }); }

    if (!adminToken) return send(res, 503, { ok: false, error: 'admin_auth_not_configured' });
    if (!safeTokenEqual(req.headers.authorization, adminToken)) {
      return send(res, 401, { ok: false, error: 'unauthorized' });
    }

    if (req.method === 'GET' && url.pathname === '/v1/heartbeat') {
      const heartbeatAt = new Date(lastHeartbeatAt);
      const leaseSeconds = 30;
      let capacity;
      try { capacity = await capacityProvider(); }
      catch { return send(res, 503, { ok: false, error: 'capacity_sample_unavailable' }); }
      return send(res, 200, {
        nodeId, region, capacityClass, status: 'agent-responsive',
        heartbeatAt: heartbeatAt.toISOString(),
        leaseExpiresAt: new Date(heartbeatAt.getTime() + leaseSeconds * 1000).toISOString(),
        leaseSeconds, executionMode, capacity, workloads: [...workloads.values()]
      });
    }

    if (req.method === 'POST' && url.pathname === '/v1/workloads') {
      try {
        const input = await readJson(req);
        if (typeof input.workloadId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(input.workloadId)) {
          return send(res, 400, { ok: false, error: 'invalid_workload_id' });
        }
        if (typeof input.image !== 'string' || input.image.length > 512) {
          return send(res, 400, { ok: false, error: 'invalid_image_reference' });
        }
        const existing = workloads.get(input.workloadId);
        if (existing && existing.image !== input.image) {
          return send(res, 409, { ok: false, error: 'workload_id_conflict' });
        }
        if (existing && !ociRuntime) {
          return send(res, 200, { ok: true, idempotent: true, workload: existing });
        }

        if (ociRuntime) {
          const result = await ociRuntime.ensureRunning({
            workloadId: input.workloadId,
            image: input.image
          });
          const workload = {
            workloadId: input.workloadId,
            image: input.image,
            status: result.status,
            containerId: result.containerId,
            containerName: result.containerName,
            executionMode,
            acceptedAt: existing?.acceptedAt || new Date().toISOString()
          };
          workloads.set(input.workloadId, workload);
          await persistState();
          return send(res, 202, { ok: true, idempotent: result.idempotent, workload });
        }

        const workload = {
          workloadId: input.workloadId,
          image: input.image,
          desiredState: 'running',
          status: 'queued-for-dispatch',
          executionMode,
          acceptedAt: new Date().toISOString()
        };
        workloads.set(workload.workloadId, workload);
        await persistState();
        return send(res, 202, { ok: true, workload });
      } catch (error) {
        const status = error.statusCode || (error.code === 'INVALID_IMAGE_DIGEST' ? 400 : 502);
        return send(res, status, { ok: false, error: error.publicCode || 'runtime_operation_failed' });
      }
    }

    const stopMatch = url.pathname.match(/^\/v1\/workloads\/([a-zA-Z0-9][a-zA-Z0-9._:-]{0,127})\/stop$/);
    if (req.method === 'POST' && stopMatch) {
      const workload = workloads.get(stopMatch[1]);
      if (!workload) return send(res, 404, { ok: false, error: 'workload_not_found' });
      if (ociRuntime) {
        try {
          const result = await ociRuntime.stop(workload.workloadId, workload.image);
          workload.status = result.status === 'not-found' ? 'not-found' : result.status;
          workload.desiredState = 'stopped';
          await persistState();
          return send(res, 200, { ok: true, idempotent: result.idempotent, workload });
        } catch (error) {
          return send(res, error.statusCode || 502, { ok: false, error: error.publicCode || 'runtime_stop_failed' });
        }
      }
      workload.desiredState = 'stopped';
      workload.status = 'stopped';
      await persistState();
      return send(res, 200, { ok: true, workload });
    }

    const workloadMatch = url.pathname.match(/^\/v1\/workloads\/([a-zA-Z0-9][a-zA-Z0-9._:-]{0,127})$/);
    if (req.method === 'GET' && workloadMatch) {
      const workload = workloads.get(workloadMatch[1]);
      if (!workload) return send(res, 404, { ok: false, error: 'workload_not_found' });
      if (ociRuntime) {
        try {
          const state = await ociRuntime.inspect(workload.workloadId, workload.image);
          if (state) {
            workload.status = state.status;
            workload.containerId = state.containerId;
          }
        } catch {
          return send(res, 502, { ok: false, error: 'runtime_inspection_failed' });
        }
      }
      await persistState();
      return send(res, 200, { ok: true, workload });
    }

    if (req.method === 'GET' && url.pathname === '/v1/workloads') {
      return send(res, 200, { ok: true, nodeId, executionMode, workloads: [...workloads.values()] });
    }
    return send(res, 404, { ok: false, error: 'not_found' });
  });
  server.on('close', () => clearInterval(heartbeatTimer));
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const adminToken = process.env.SUPER_CLOUD_ADMIN_TOKEN || '';
  const ociRuntime = process.env.OCI_RUNTIME_ENABLED === 'true' ? createOciRuntime() : null;
  const server = createNodeAgentServer({ adminToken, ociRuntime });
  server.listen(PORT, HOST, () => console.log(`node-agent ${NODE_ID} listening on ${HOST}:${PORT} (${ociRuntime ? 'oci-docker' : 'registry-only'})`));
}
