import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readCgroupV2Limits } from './cgroup-v2.mjs';

async function withCgroup(files, run) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'node01-cgroup-v2-'));
  try {
    for (const [name, value] of Object.entries(files)) await fs.writeFile(path.join(root, name), value);
    await run(root);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

test('reads cgroup v2 CPU quota and memory limit/current usage', async () => {
  await withCgroup({
    'cpu.max': '150000 100000\n',
    'memory.max': '1073741824\n',
    'memory.current': '268435456\n'
  }, async root => {
    assert.deepEqual(await readCgroupV2Limits({ root }), {
      scope: 'cgroup-v2', cpuQuotaCores: 1.5,
      memoryLimitBytes: 1073741824, memoryCurrentBytes: 268435456
    });
  });
});

test('reports unlimited cgroup controls without inventing limits', async () => {
  await withCgroup({
    'cpu.max': 'max 100000\n',
    'memory.max': 'max\n',
    'memory.current': '0\n'
  }, async root => {
    assert.deepEqual(await readCgroupV2Limits({ root }), {
      scope: 'cgroup-v2', cpuQuotaCores: null,
      memoryLimitBytes: null, memoryCurrentBytes: 0
    });
  });
});

test('reads cumulative cgroup CPU usage and throttling counters', async () => {
  await withCgroup({
    'cpu.stat': 'usage_usec 1234567\nuser_usec 900000\nsystem_usec 334567\nnr_periods 400\nnr_throttled 12\nthrottled_usec 76543\n'
  }, async root => {
    assert.deepEqual(await readCgroupV2Limits({ root }), {
      scope: 'cgroup-v2', cpuQuotaCores: null,
      memoryLimitBytes: null, memoryCurrentBytes: null,
      cpuUsageUsec: 1234567, cpuThrottledUsec: 76543,
      cpuPeriods: 400, cpuThrottledPeriods: 12
    });
  });
});

test('returns null when cgroup v2 controls are not mounted', async () => {
  await withCgroup({}, async root => assert.equal(await readCgroupV2Limits({ root }), null));
});

test('rejects malformed or unsafe cgroup limits and CPU counters', async () => {
  await withCgroup({ 'cpu.max': 'not-a-limit 100000\n' }, async root => {
    await assert.rejects(readCgroupV2Limits({ root }), /invalid_cgroup_cpu_max/);
  });
  await withCgroup({ 'memory.max': '-1\n' }, async root => {
    await assert.rejects(readCgroupV2Limits({ root }), /invalid_cgroup_memory_max/);
  });
  await withCgroup({ 'memory.max': '1024\n' }, async root => {
    await assert.rejects(readCgroupV2Limits({ root }), /cgroup_memory_current_unavailable/);
  });
  await withCgroup({ 'cpu.stat': 'usage_usec nope\n' }, async root => {
    await assert.rejects(readCgroupV2Limits({ root }), /invalid_cgroup_cpu_stat/);
  });
});
