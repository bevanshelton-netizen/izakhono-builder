import fs from 'node:fs/promises';
import path from 'node:path';

const UNLIMITED = 'max';

function parseCpuMax(value) {
  const parts = value.trim().split(/\\s+/);
  if (parts.length !== 2 || !/^\\d+$/.test(parts[1])) throw new Error('invalid_cgroup_cpu_max');
  if (parts[0] === UNLIMITED) return null;
  if (!/^\\d+$/.test(parts[0])) throw new Error('invalid_cgroup_cpu_max');
  const quota = Number(parts[0]), period = Number(parts[1]);
  if (!Number.isSafeInteger(quota) || quota <= 0 || !Number.isSafeInteger(period) || period <= 0) {
    throw new Error('invalid_cgroup_cpu_max');
  }
  return quota / period;
}

function parseLimit(value, code) {
  const raw = value.trim();
  if (raw === UNLIMITED) return null;
  if (!/^\\d+$/.test(raw)) throw new Error(code);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(code);
  return parsed;
}

async function readOptional(file, readFile) {
  try { return await readFile(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

/** Read cgroup v2 limits only; absence means no cgroup-v2 limit was observable. */
export async function readCgroupV2Limits({
  root = '/sys/fs/cgroup',
  readFile = fs.readFile
} = {}) {
  const [cpuMax, memoryMax, memoryCurrent] = await Promise.all([
    readOptional(path.join(root, 'cpu.max'), readFile),
    readOptional(path.join(root, 'memory.max'), readFile),
    readOptional(path.join(root, 'memory.current'), readFile)
  ]);
  if (cpuMax === null && memoryMax === null && memoryCurrent === null) return null;

  const cpuQuotaCores = cpuMax === null ? null : parseCpuMax(cpuMax);
  const memoryLimitBytes = memoryMax === null ? null : parseLimit(memoryMax, 'invalid_cgroup_memory_max');
  let memoryCurrentBytes = null;
  if (memoryCurrent !== null) {
    const rawCurrent = memoryCurrent.trim();
    if (!/^\\d+$/.test(rawCurrent)) throw new Error('invalid_cgroup_memory_current');
    memoryCurrentBytes = Number(rawCurrent);
    if (!Number.isSafeInteger(memoryCurrentBytes) || memoryCurrentBytes < 0) throw new Error('invalid_cgroup_memory_current');
  }
  if (memoryLimitBytes !== null && memoryCurrentBytes === null) {
    throw new Error('cgroup_memory_current_unavailable');
  }
  return {
    scope: 'cgroup-v2',
    cpuQuotaCores,
    memoryLimitBytes,
    memoryCurrentBytes
  };
}
