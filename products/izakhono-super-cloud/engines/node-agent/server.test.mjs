import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createNodeAgentServer } from './server.mjs';

async function withServer(options, run) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'node01-agent-'));
  const server = createNodeAgentServer({ ...options, dataDir });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try { await run(`http://127.0.0.1:${address.port}`, dataDir); }
  finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}

test('health remains public while admin routes fail closed without a token', async () => {
  await withServer({ adminToken: '' }, async base => {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const admin = await fetch(`${base}/v1/heartbeat`);
    assert.equal(admin.status, 503);
    assert.equal((await admin.json()).error, 'admin_auth_not_configured');
  });
});

test('readiness is distinct from liveness and fails closed on missing or stale dependencies', async () => {
  const capacity = () => ({
    scope: 'agent-visible-os', sampledAt: new Date().toISOString(), cpuCount: 2, effectiveCpuCores: 2,
    totalMemoryBytes: 4_000_000_000, freeMemoryBytes: 2_000_000_000,
    diskTotalBytes: 100_000_000_000, diskAvailableBytes: 50_000_000_000, diskAvailablePercent: 50
  });
  await withServer({ adminToken: 'test-secret', getCapacity: capacity }, async base => {
    const response = await fetch(`${base}/ready`);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.status, 'ready');
    assert.deepEqual(payload.checks, {
      adminAuthConfigured: true, workloadState: true, capacitySample: true
    });
  });
  await withServer({ adminToken: '', getCapacity: capacity }, async base => {
    const response = await fetch(`${base}/ready`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, 'not-ready');
  });
  await withServer({
    adminToken: 'test-secret',
    getCapacity: async () => ({ ...capacity(), sampledAt: new Date(Date.now() - 60_000).toISOString() })
  }, async base => {
    const response = await fetch(`${base}/ready`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).checks.capacitySample, false);
  });
});

test('admin routes require a valid bearer token', async () => {
  await withServer({ adminToken: 'test-secret', getCapacity: async () => ({ scope: 'agent-visible-os', sampledAt: new Date().toISOString(), cpuCount: 4, effectiveCpuCores: 4, load1: 2, loadPerCpu: 0.5, totalMemoryBytes: 8_000_000_000, freeMemoryBytes: 4_000_000_000, memoryAvailablePercent: 50, diskTotalBytes: 100_000_000_000, diskAvailableBytes: 50_000_000_000, diskAvailablePercent: 50 }) }, async base => {
    const denied = await fetch(`${base}/v1/heartbeat`);
    assert.equal(denied.status, 401);
    const allowed = await fetch(`${base}/v1/heartbeat`, { headers: { authorization: 'Bearer test-secret' } });
    assert.equal(allowed.status, 200);
    const heartbeat = await allowed.json();
    assert.equal(heartbeat.executionMode, 'registry-only');
    assert.equal(heartbeat.status, 'agent-responsive');
    assert.equal(heartbeat.leaseSeconds, 30);
    assert.ok(Date.parse(heartbeat.leaseExpiresAt) > Date.parse(heartbeat.heartbeatAt));
    assert.equal(heartbeat.capacity.scope, 'agent-visible-os');
    assert.equal(heartbeat.capacity.memoryAvailablePercent, 50);
  });
});

test('heartbeat capacity is constrained by detected cgroup v2 CPU and memory limits', async () => {
  await withServer({
    adminToken: 'test-secret',
    getCgroupLimits: async () => ({
      scope: 'cgroup-v2', cpuQuotaCores: 0.5,
      memoryLimitBytes: 2_000_000_000, memoryCurrentBytes: 1_000_000_000
    })
  }, async base => {
    const response = await fetch(`${base}/v1/heartbeat`, {
      headers: { authorization: 'Bearer test-secret' }
    });
    assert.equal(response.status, 200);
    const capacity = (await response.json()).capacity;
    assert.equal(capacity.containerLimits.scope, 'cgroup-v2');
    assert.equal(capacity.effectiveCpuCores, 0.5);
    assert.ok(capacity.cpuCount >= capacity.effectiveCpuCores);
    assert.ok(Math.abs(capacity.loadPerCpu - capacity.load1 / 0.5) < 0.000001);
    assert.ok(capacity.totalMemoryBytes <= 2_000_000_000);
    assert.ok(capacity.freeMemoryBytes <= 1_000_000_000);
  });
});

test('heartbeat reports interval cgroup CPU usage and throttling after a baseline sample', async () => {
  let usage = 1_000_000;
  let throttled = 100_000;
  let periods = 100;
  let throttledPeriods = 10;
  await withServer({
    adminToken: 'test-secret',
    getCgroupLimits: async () => ({
      scope: 'cgroup-v2', cpuQuotaCores: 1,
      memoryLimitBytes: 2_000_000_000, memoryCurrentBytes: 500_000_000,
      cpuUsageUsec: usage, cpuThrottledUsec: throttled,
      cpuPeriods: periods, cpuThrottledPeriods: throttledPeriods
    })
  }, async base => {
    const headers = { authorization: 'Bearer test-secret' };
    const first = await fetch(`${base}/v1/heartbeat`, { headers });
    assert.equal(first.status, 200);
    assert.equal((await first.json()).capacity.containerCpuInterval, null);
    await new Promise(resolve => setTimeout(resolve, 20));
    usage += 20_000;
    throttled += 5_000;
    periods += 10;
    throttledPeriods += 2;
    const second = await fetch(`${base}/v1/heartbeat`, { headers });
    assert.equal(second.status, 200);
    const cpu = (await second.json()).capacity.containerCpuInterval;
    assert.equal(cpu.scope, 'cgroup-v2-interval');
    assert.equal(cpu.cpuUsageDeltaUsec, 20_000);
    assert.equal(cpu.cpuThrottledDeltaUsec, 5_000);
    assert.equal(cpu.periodsDelta, 10);
    assert.equal(cpu.throttledPeriodsDelta, 2);
    assert.equal(cpu.throttledPeriodPercent, 20);
    assert.ok(cpu.cpuCoresUsed > 0);
  });
});

test('workload registry validates input and is idempotent without claiming execution', async () => {
  await withServer({ adminToken: 'test-secret' }, async base => {
    const headers = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };
    const payload = JSON.stringify({ workloadId: 'app-01', image: 'registry.example/app:1.0' });
    const first = await fetch(`${base}/v1/workloads`, { method: 'POST', headers, body: payload });
    assert.equal(first.status, 202);
    const workload = (await first.json()).workload;
    assert.equal(workload.status, 'queued-for-dispatch');
    assert.equal(workload.executionMode, 'registry-only');

    const repeat = await fetch(`${base}/v1/workloads`, { method: 'POST', headers, body: payload });
    assert.equal(repeat.status, 200);
    assert.equal((await repeat.json()).idempotent, true);

    const conflict = await fetch(`${base}/v1/workloads`, {
      method: 'POST', headers,
      body: JSON.stringify({ workloadId: 'app-01', image: 'registry.example/app:2.0' })
    });
    assert.equal(conflict.status, 409);
  });
});

test('oversized request bodies are rejected', async () => {
  await withServer({ adminToken: 'test-secret' }, async base => {
    const response = await fetch(`${base}/v1/workloads`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ workloadId: 'app-02', image: 'x'.repeat(70 * 1024) })
    });
    assert.equal(response.status, 413);
  });
});

test('authenticated workload stop updates desired state in registry-only mode', async () => {
  await withServer({ adminToken: 'test-secret' }, async base => {
    const headers = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };
    const created = await fetch(`${base}/v1/workloads`, {
      method: 'POST', headers,
      body: JSON.stringify({ workloadId: 'stop-me', image: 'registry.example/app:1.0' })
    });
    assert.equal(created.status, 202);
    const stopped = await fetch(`${base}/v1/workloads/stop-me/stop`, { method: 'POST', headers });
    assert.equal(stopped.status, 200);
    const workload = (await stopped.json()).workload;
    assert.equal(workload.desiredState, 'stopped');
    assert.equal(workload.status, 'stopped');
  });
});

test('workload registry survives an agent process restart', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'node01-persist-'));
  const headers = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };
  const first = createNodeAgentServer({ adminToken: 'test-secret', dataDir });
  await new Promise(resolve => first.listen(0, '127.0.0.1', resolve));
  const address = first.address();
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const created = await fetch(`${base}/v1/workloads`, {
      method: 'POST', headers,
      body: JSON.stringify({ workloadId: 'persist-me', image: 'registry.example/app:1.0' })
    });
    assert.equal(created.status, 202);
  } finally {
    await new Promise((resolve, reject) => first.close(error => error ? reject(error) : resolve()));
  }
  const second = createNodeAgentServer({ adminToken: 'test-secret', dataDir });
  await new Promise(resolve => second.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${second.address().port}/v1/workloads/persist-me`, { headers });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).workload.workloadId, 'persist-me');
  } finally {
    await new Promise((resolve, reject) => second.close(error => error ? reject(error) : resolve()));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});


test('OCI-enabled agent reconciles persisted workload status after restart',async()=>{
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'node01-oci-recovery-'));
  await fs.writeFile(path.join(dataDir,'workloads.json'),JSON.stringify([{
    workloadId:'recover-me',image:'registry.example/app@sha256:'+'c'.repeat(64),
    status:'running',executionMode:'oci-docker'
  }]));
  let inspections=0;
  const ociRuntime={
    inspect:async(workloadId,image)=>{
      inspections++;
      assert.equal(workloadId,'recover-me');
      assert.match(image,/@sha256:/);
      return {workloadId,image,status:'running',containerId:'container-123',containerName:'izk-node01-recover'};
    }
  };
  const server=createNodeAgentServer({adminToken:'test-secret',dataDir,ociRuntime});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const response=await fetch(`http://127.0.0.1:${server.address().port}/v1/workloads`,{
      headers:{authorization:'Bearer test-secret'}
    });
    assert.equal(response.status,200);
    const payload=await response.json();
    assert.equal(inspections,1);
    assert.equal(payload.workloads[0].status,'running');
    assert.equal(payload.workloads[0].containerId,'container-123');
  } finally {
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await fs.rm(dataDir,{recursive:true,force:true});
  }
});
