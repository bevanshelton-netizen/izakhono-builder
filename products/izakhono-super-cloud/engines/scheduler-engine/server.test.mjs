import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSchedulerServer } from './server.mjs';

const image='registry.izakhono.local/apps/demo@sha256:'+'b'.repeat(64);
const currentTime=Date.parse('2026-11-29T12:00:00.000Z');
const freshHeartbeat=()=>({
  nodeId:'NODE01',region:'za-jhb-01',capacityClass:'owned',status:'agent-responsive',
  heartbeatAt:new Date(currentTime-1000).toISOString(),
  leaseExpiresAt:new Date(currentTime+29_000).toISOString(),leaseSeconds:30,
  capacity:{scope:'agent-visible-os',sampledAt:new Date(currentTime-500).toISOString(),
    cpuCount:4,effectiveCpuCores:4,loadScope:'host-load-average',load1:1,loadPerCpu:0.25,totalMemoryBytes:8_000_000_000,
    freeMemoryBytes:4_000_000_000,memoryAvailablePercent:50,diskTotalBytes:100_000_000_000,diskAvailableBytes:50_000_000_000,diskAvailablePercent:50}
});

async function withServer(options, run, dataDir) {
  const directory=dataDir || await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-scheduler-'));
  const server=createSchedulerServer({now:()=>currentTime,dataDir:directory,...options});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally {
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    if(!dataDir) await fs.rm(directory,{recursive:true,force:true});
  }
}

const headers={'content-type':'application/json',authorization:'Bearer scheduler-secret'};


test('refuses scheduling and dispatch for missing, stale, overloaded or memory-starved capacity',async()=>{
  const badReports=[
    null,
    {...freshHeartbeat(),capacity:undefined},
    {...freshHeartbeat(),capacity:{...freshHeartbeat().capacity,sampledAt:new Date(currentTime-31_000).toISOString()}},
    {...freshHeartbeat(),capacity:{...freshHeartbeat().capacity,load1:8,loadPerCpu:2}},
    {...freshHeartbeat(),capacity:{...freshHeartbeat().capacity,freeMemoryBytes:800_000_000,memoryAvailablePercent:10}},
    {...freshHeartbeat(),capacity:{...freshHeartbeat().capacity,diskAvailableBytes:5_000_000_000,diskAvailablePercent:5}},
    {...freshHeartbeat(),capacity:{...freshHeartbeat().capacity,scope:'host-hardware-unverified'}}
  ];
  for(const report of badReports) {
    let calls=0;
    await withServer({adminToken:'scheduler-secret',heartbeat:async()=>report,dispatch:async()=>{calls++;}},async base=>{
      for(const route of ['/v1/schedule','/v1/dispatch']) {
        const response=await fetch(base+route,{method:'POST',headers,body:JSON.stringify({workloadId:'capacity-gated-job',image})});
        assert.equal(response.status,503);
        assert.equal((await response.json()).error,'node_capacity_unavailable');
      }
      assert.equal(calls,0);
    });
  }
});

test('authenticated dispatch requires a fresh NODE01 lease and persists its plan', async()=>{
  const received=[];
  await withServer({
    adminToken:'scheduler-secret',nodeRegion:'za-jhb-01',heartbeat:async()=>freshHeartbeat(),
    dispatch:async input=>{received.push(input);return {ok:true,workload:{status:'queued-for-dispatch',executionMode:'registry-only'}};}
  },async base=>{
    const response=await fetch(base+'/v1/dispatch',{method:'POST',headers,body:JSON.stringify({workloadId:'tenant-01:job-01',image})});
    const payload=await response.json();
    assert.equal(response.status,202);
    assert.equal(payload.plan.state,'queued-for-dispatch');
    assert.equal(payload.plan.nodeId,'NODE01');
    assert.equal(payload.plan.executionMode,'registry-only');
    assert.equal(payload.plan.leaseExpiresAt,freshHeartbeat().leaseExpiresAt);
    assert.deepEqual(received,[{workloadId:'tenant-01:job-01',image}]);
    const lookup=await fetch(base+'/v1/plans/'+payload.plan.id,{headers});
    assert.equal((await lookup.json()).plan.id,payload.plan.id);
  });
});

test('refuses schedule and dispatch when NODE01 heartbeat is unavailable or expired',async()=>{
  for(const heartbeat of [
    async()=>{throw new Error('offline');},
    async()=>({...freshHeartbeat(),leaseExpiresAt:new Date(currentTime-1).toISOString()}),
    async()=>({...freshHeartbeat(),heartbeatAt:new Date(currentTime-31_000).toISOString()}),
    async()=>({...freshHeartbeat(),heartbeatAt:new Date(currentTime+10_000).toISOString()}),
    async()=>({...freshHeartbeat(),leaseSeconds:300}),
    async()=>({...freshHeartbeat(),nodeId:'NODE02'})
  ]) {
    let calls=0;
    await withServer({adminToken:'scheduler-secret',heartbeat,dispatch:async()=>{calls++;}},async base=>{
      for(const route of ['/v1/schedule','/v1/dispatch']) {
        const response=await fetch(base+route,{method:'POST',headers,body:JSON.stringify({workloadId:'job-1',image})});
        assert.equal(response.status,503);
        assert.equal((await response.json()).error,'node_capacity_unavailable');
      }
      assert.equal(calls,0);
    });
  }
});

test('authenticated schedule only advertises a live owned local node',async()=>{
  await withServer({adminToken:'scheduler-secret',heartbeat:async()=>freshHeartbeat()},async base=>{
    const response=await fetch(base+'/v1/schedule',{method:'POST',headers,body:JSON.stringify({workloadId:'job-plan'})});
    const plan=await response.json();
    assert.equal(response.status,202);
    assert.equal(plan.nodeId,'NODE01');
    assert.equal(plan.capacityClass,'owned');
  });
});

test('rejects unauthenticated dispatch and does not call NODE01', async()=>{
  let calls=0;
  await withServer({adminToken:'scheduler-secret',heartbeat:async()=>freshHeartbeat(),dispatch:async()=>{calls++;}},async base=>{
    const response=await fetch(base+'/v1/dispatch',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workloadId:'job-1',image})});
    assert.equal(response.status,401);
    assert.equal(calls,0);
  });
});

test('refuses dispatch to a different region until that owned node has its own enrollment', async()=>{
  let calls=0;
  await withServer({adminToken:'scheduler-secret',nodeRegion:'za-jhb-01',heartbeat:async()=>freshHeartbeat(),dispatch:async()=>{calls++;}},async base=>{
    const response=await fetch(base+'/v1/dispatch',{method:'POST',headers,body:JSON.stringify({region:'za-cpt-01',workloadId:'job-2',image})});
    assert.equal(response.status,409);
    assert.equal((await response.json()).error,'target_node_not_connected');
    assert.equal(calls,0);
  });
});

test('scheduler plans survive a process restart using the same data directory',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-scheduler-restart-'));
  let planId;
  try {
    await withServer({adminToken:'scheduler-secret',heartbeat:async()=>freshHeartbeat()},async base=>{
      const response=await fetch(base+'/v1/schedule',{method:'POST',headers,body:JSON.stringify({workloadId:'restart-job'})});
      planId=(await response.json()).id;
      assert.equal(response.status,202);
    },directory);
    await withServer({adminToken:'scheduler-secret',heartbeat:async()=>freshHeartbeat()},async base=>{
      const response=await fetch(base+'/v1/plans/'+planId,{headers});
      assert.equal(response.status,200);
      assert.equal((await response.json()).plan.workloadId,'restart-job');
    },directory);
  } finally { await fs.rm(directory,{recursive:true,force:true}); }
});


test('scheduler restart marks interrupted dispatch outcome unknown without replaying it',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-scheduler-dispatch-recovery-'));
  const planId='11111111-1111-4111-8111-111111111111';
  await fs.writeFile(path.join(directory,'plans.json'),JSON.stringify([{
    id:planId,workloadId:'possibly-submitted-job',state:'dispatching',
    nodeId:'NODE01',targetRegion:'za-jhb-01'
  }]));
  let dispatchCalls=0;
  try {
    await withServer({
      adminToken:'scheduler-secret',
      heartbeat:async()=>freshHeartbeat(),
      dispatch:async()=>{dispatchCalls++;throw new Error('must-not-replay');}
    },async base=>{
      const response=await fetch(base+'/v1/plans/'+planId,{headers});
      const payload=await response.json();
      assert.equal(response.status,200);
      assert.equal(payload.plan.state,'dispatch-outcome-unknown');
      assert.match(payload.plan.recoveryNote,/requires reconciliation/);
      assert.ok(payload.plan.recoveredAt);
      assert.equal(dispatchCalls,0);
    },directory);
    const stored=JSON.parse(await fs.readFile(path.join(directory,'plans.json'),'utf8'));
    assert.equal(stored[0].state,'dispatch-outcome-unknown');
  } finally { await fs.rm(directory,{recursive:true,force:true}); }
});

test('scheduler admin authentication rejects missing, malformed and incorrect bearer tokens',async()=>{
  await withServer({adminToken:'scheduler-secret',heartbeat:async()=>freshHeartbeat()},async base=>{
    for(const authorization of [undefined,'Basic scheduler-secret','Bearer wrong','Bearer scheduler-secret-extra','']) {
      const requestHeaders={'content-type':'application/json',...(authorization===undefined?{}:{authorization})};
      const response=await fetch(base+'/v1/status',{headers:requestHeaders});
      assert.equal(response.status,401);
      assert.equal((await response.json()).error,'unauthorized');
    }
    const accepted=await fetch(base+'/v1/status',{headers});
    assert.equal(accepted.status,200);
  });
});


test('blocks scheduling and dispatch when measured cgroup CPU pressure is high or malformed', async () => {
  const base = freshHeartbeat();
  const pressure = {
    scope: 'cgroup-v2-interval', intervalMs: 2000,
    cpuCoresUsed: 3.8, throttledPeriodPercent: 5
  };
  const badReports = [
    { ...base, capacity: { ...base.capacity, containerCpuInterval: pressure } },
    { ...base, capacity: { ...base.capacity, containerCpuInterval: {
      ...pressure, cpuCoresUsed: 0.5, throttledPeriodPercent: 35
    } } },
    { ...base, capacity: { ...base.capacity, containerCpuInterval: {
      ...pressure, cpuCoresUsed: 0.5, throttledPeriodPercent: 5, intervalMs: 0
    } } },
    { ...base, capacity: { ...base.capacity, containerCpuInterval: {
      ...pressure, cpuCoresUsed: 0.5, throttledPeriodPercent: 5, intervalMs: 120_001
    } } },
    { ...base, capacity: { ...base.capacity, containerCpuInterval: {
      ...pressure, cpuCoresUsed: 0.5, throttledPeriodPercent: 5, scope: 'host'
    } } },
    { ...base, capacity: { ...base.capacity, containerCpuInterval: {
      scope: 'cgroup-v2-interval', intervalMs: 2000, cpuCoresUsed: 0.5
    } } }
  ];
  for (const report of badReports) {
    let dispatchCalls = 0;
    await withServer({
      adminToken: 'scheduler-secret', heartbeat: async () => report,
      dispatch: async () => { dispatchCalls++; }
    }, async url => {
      for (const route of ['/v1/schedule', '/v1/dispatch']) {
        const response = await fetch(url + route, {
          method: 'POST', headers,
          body: JSON.stringify({ workloadId: 'cpu-pressure-job', image })
        });
        assert.equal(response.status, 503);
        assert.equal((await response.json()).error, 'node_capacity_unavailable');
      }
      assert.equal(dispatchCalls, 0);
    });
  }
});

test('accepts valid cgroup CPU interval below conservative pressure thresholds', async () => {
  const report = freshHeartbeat();
  report.capacity.containerCpuInterval = {
    scope: 'cgroup-v2-interval', intervalMs: 2000,
    cpuCoresUsed: 1.2, throttledPeriodPercent: 8
  };
  await withServer({
    adminToken: 'scheduler-secret', heartbeat: async () => report
  }, async url => {
    const response = await fetch(url + '/v1/schedule', {
      method: 'POST', headers,
      body: JSON.stringify({ workloadId: 'cpu-healthy-job' })
    });
    assert.equal(response.status, 202);
  });
});
