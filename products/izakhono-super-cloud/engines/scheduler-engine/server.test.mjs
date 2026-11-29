import test from 'node:test';
import assert from 'node:assert/strict';
import { createSchedulerServer } from './server.mjs';

async function withServer(options, run) {
  const server=createSchedulerServer(options);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
}

const image='registry.izakhono.local/apps/demo@sha256:'+'b'.repeat(64);

test('authenticated dispatch forwards only owned local-region workloads to NODE01', async()=>{
  const received=[];
  await withServer({
    adminToken:'scheduler-secret',
    nodeRegion:'za-jhb-01',
    dispatch:async input=>{received.push(input);return {ok:true,workload:{status:'queued-for-dispatch',executionMode:'registry-only'}};}
  },async base=>{
    const response=await fetch(base+'/v1/dispatch',{method:'POST',headers:{authorization:'Bearer scheduler-secret','content-type':'application/json'},body:JSON.stringify({workloadId:'tenant-01:job-01',image})});
    const payload=await response.json();
    assert.equal(response.status,202);
    assert.equal(payload.plan.state,'queued-for-dispatch');
    assert.equal(payload.plan.nodeId,'NODE01');
    assert.equal(payload.plan.executionMode,'registry-only');
    assert.deepEqual(received,[{workloadId:'tenant-01:job-01',image}]);
    const lookup=await fetch(base+'/v1/plans/'+payload.plan.id,{headers:{authorization:'Bearer scheduler-secret'}});
    assert.equal((await lookup.json()).plan.id,payload.plan.id);
  });
});

test('rejects unauthenticated dispatch and does not call NODE01', async()=>{
  let calls=0;
  await withServer({adminToken:'scheduler-secret',dispatch:async()=>{calls++;}},async base=>{
    const response=await fetch(base+'/v1/dispatch',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workloadId:'job-1',image})});
    assert.equal(response.status,401);
    assert.equal(calls,0);
  });
});

test('refuses dispatch to a different region until that owned node is enrolled', async()=>{
  let calls=0;
  await withServer({adminToken:'scheduler-secret',nodeRegion:'za-jhb-01',dispatch:async()=>{calls++;}},async base=>{
    const response=await fetch(base+'/v1/dispatch',{method:'POST',headers:{authorization:'Bearer scheduler-secret','content-type':'application/json'},body:JSON.stringify({region:'za-cpt-01',workloadId:'job-2',image})});
    assert.equal(response.status,409);
    assert.equal((await response.json()).error,'target_node_not_connected');
    assert.equal(calls,0);
  });
});
