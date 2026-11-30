import fs from 'node:fs/promises';
import path from 'node:path';

const UNLIMITED = 'max';

function parseCpuMax(value) {
  const parts = value.trim().split(/\s+/);
  if (parts.length !== 2 || !/^\d+$/.test(parts[1])) throw new Error('invalid_cgroup_cpu_max');
  if (parts[0] === UNLIMITED) return null;
  if (!/^\d+$/.test(parts[0])) throw new Error('invalid_cgroup_cpu_max');
  const quota = Number(parts[0]), period = Number(parts[1]);
  if (!Number.isSafeInteger(quota) || quota <= 0 || !Number.isSafeInteger(period) || period <= 0) {
    throw new Error('invalid_cgroup_cpu_max');
  }
  return quota / period;
}

function parseLimit(value, code) {
  const raw = value.trim();
  if (raw === UNLIMITED) return null;
  if (!/^\d+$/.test(raw)) throw new Error(code);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(code);
  return parsed;
}

function parseCpuStat(value) {
  const fields = new Map();
  for (const line of value.trim().split(/\n+/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length !== 2 || !/^[a-z_]+$/.test(parts[0]) || !/^\d+$/.test(parts[1]) || fields.has(parts[0])) {
      throw new Error('invalid_cgroup_cpu_stat');
    }
    const number = Number(parts[1]);
    if (!Number.isSafeInteger(number) || number < 0) throw new Error('invalid_cgroup_cpu_stat');
    fields.set(parts[0], number);
  }
  if (!fields.has('usage_usec') ||
      (fields.has('nr_periods') && fields.has('nr_throttled') &&
        fields.get('nr_throttled') > fields.get('nr_periods'))) {
    throw new Error('invalid_cgroup_cpu_stat');
  }
  return {
    cpuUsageUsec: fields.get('usage_usec'),
    cpuThrottledUsec: fields.has('throttled_usec') ? fields.get('throttled_usec') : null,
    cpuPeriods: fields.has('nr_periods') ? fields.get('nr_periods') : null,
    cpuThrottledPeriods: fields.has('nr_throttled') ? fields.get('nr_throttled') : null
  };
}

async function readOptional(file, readFile) {
  try { return await readFile(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

/** Read cgroup v2 limits and cumulative CPU counters; absence means no cgroup-v2 data was observable. */
export async function readCgroupV2Limits({
  root = '/sys/fs/cgroup',
  readFile = fs.readFile
} = {}) {
  const [cpuMax, memoryMax, memoryCurrent, cpuStat] = await Promise.all([
    readOptional(path.join(root, 'cpu.max'), readFile),
    readOptional(path.join(root, 'memory.max'), readFile),
    readOptional(path.join(root, 'memory.current'), readFile),
    readOptional(path.join(root, 'cpu.stat'), readFile)
  ]);
  if (cpuMax === null && memoryMax === null && memoryCurrent === null && cpuStat === null) return null;

  const cpuQuotaCores = cpuMax === null ? null : parseCpuMax(cpuMax);
  const memoryLimitBytes = memoryMax === null ? null : parseLimit(memoryMax, 'invalid_cgroup_memory_max');
  let memoryCurrentBytes = null;
  if (memoryCurrent !== null) {
    const rawCurrent = memoryCurrent.trim();
    if (!/^\d+$/.test(rawCurrent)) throw new Error('invalid_cgroup_memory_current');
    memoryCurrentBytes = Number(rawCurrent);
    if (!Number.isSafeInteger(memoryCurrentBytes) || memoryCurrentBytes < 0) throw new Error('invalid_cgroup_memory_current');
  }
  if (memoryLimitBytes !== null && memoryCurrentBytes === null) {
    throw new Error('cgroup_memory_current_unavailable');
  }
  const cpuCounters = cpuStat === null ? {} : parseCpuStat(cpuStat);
  return {
    scope: 'cgroup-v2',
    cpuQuotaCores,
    memoryLimitBytes,
    memoryCurrentBytes,
    ...cpuCounters
  };
}

/**
 * Derive interval rates from two samples of the same cgroup. Returns null for
 * first samples, invalid intervals, or counter resets (including cgroup replacement).
 */
export function deriveCgroupCpuRates(previous, current) {
  if (!previous || !current || previous.scope !== 'cgroup-v2' || current.scope !== 'cgroup-v2') return null;
  const start = Date.parse(previous.sampledAt);
  const end = Date.parse(current.sampledAt);
  const elapsedMs = end - start;
  const counters = ['cpuUsageUsec', 'cpuThrottledUsec', 'cpuPeriods', 'cpuThrottledPeriods'];
  if (!Number.isFinite(start) || !Number.isFinite(end) || elapsedMs <= 0 ||
      counters.some(key => !Number.isSafeInteger(previous[key]) || !Number.isSafeInteger(current[key]) ||
        previous[key] < 0 || current[key] < previous[key])) return null;
  const elapsedUsec = elapsedMs * 1000;
  const usageDeltaUsec = current.cpuUsageUsec - previous.cpuUsageUsec;
  const throttledDeltaUsec = current.cpuThrottledUsec - previous.cpuThrottledUsec;
  const periodsDelta = current.cpuPeriods - previous.cpuPeriods;
  const throttledPeriodsDelta = current.cpuThrottledPeriods - previous.cpuThrottledPeriods;
  if (throttledPeriodsDelta > periodsDelta) return null;
  return {
    scope: 'cgroup-v2-interval',
    intervalMs: elapsedMs,
    cpuCoresUsed: usageDeltaUsec / elapsedUsec,
    cpuUsageDeltaUsec: usageDeltaUsec,
    cpuThrottledDeltaUsec: throttledDeltaUsec,
    periodsDelta,
    throttledPeriodsDelta,
    throttledPeriodPercent: periodsDelta > 0 ? (throttledPeriodsDelta / periodsDelta) * 100 : null
  };
}
