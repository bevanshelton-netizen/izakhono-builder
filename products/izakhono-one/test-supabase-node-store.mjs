import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createSupabaseNodeStore } from './services/supabase-node-store.mjs';

const unavailable = createSupabaseNodeStore({ url: '', key: '' });
assert.equal(unavailable.contract.available, false);
assert.equal((await unavailable.read('node-a')).reason, 'supabase_node_store_not_configured');

const calls = [];
const validAgentHash=crypto.createHash('sha256').update('agent-secret').digest('hex');
const fetchImpl = async (url, options = {}) => {
  calls.push({ url, method: options.method || 'GET' });
  if (String(url).includes('/node_agent_credentials')) return new Response(JSON.stringify([{token_hash:validAgentHash}]),{status:200,headers:{'content-type':'application/json'}});
  if (String(url).includes('/node_jobs') && options.method === 'POST') {
    const body=JSON.parse(options.body);
    return new Response(JSON.stringify([{ id:'job-1', ...body }]), { status:201, headers:{'content-type':'application/json'} });
  }
  if (String(url).includes('/rpc/')) return new Response('[]',{status:200,headers:{'content-type':'application/json'}});
  if (!options.method || options.method === 'GET') return new Response('[]', { status:200, headers:{'content-type':'application/json'} });
  if (options.method === 'PATCH') return new Response('[]',{status:200,headers:{'content-type':'application/json'}});
  return new Response('', { status:201 });
};

const store = createSupabaseNodeStore({
  url: 'https://example.supabase.co/',
  key: 'test-service-role-key',
  fetchImpl
});

assert.equal(store.contract.available, true);
assert.equal(store.contract.persistence, 'supabase');

const read = await store.read('node-a');
assert.equal(read.ok, true);
assert.equal(read.node, null);

const ready = await store.listReady();
assert.equal(ready.ok, true);
assert.deepEqual(ready.nodes, []);

const upsert = await store.upsert({
  node_id: 'node-a',
  environment: 'production',
  capabilities: ['izakhono-one'],
  runtime_version: 'node-24',
  state: 'ready',
  health: 'healthy',
  security_posture: 'ready'
});
assert.equal(upsert.ok, true);
assert.equal(upsert.node.node_id, 'node-a');

const event = await store.appendEvent({
  node_id: 'node-a',
  event_type: 'node.ready',
  correlation_id: 'test-correlation',
  payload: { revision: 'abc' }
});
assert.equal(event.ok, true);
const queued=await store.createJob({node_id:'node-a',task:'node.inspect',status:'queued',idempotency_key:'once'});
assert.equal(queued.ok,true); assert.equal(queued.job.id,'job-1');
const finished=await store.finishJob('job-1','node-a','agent-a',{status:'succeeded',result:{ok:true}});
assert.equal(finished.ok,true); assert.equal(finished.job,null);
assert.ok(calls.some(call=>call.url.includes('/rpc/finish_node_job')));
const claimed=await store.claimJob('node-a','agent-a',60);
assert.equal(claimed.ok,true); assert.equal(claimed.job,null);
const credential=await store.verifyAgentCredential('node-a','agent-secret');
assert.equal(credential.ok,true); assert.equal(credential.valid,true);
const rejectedCredential=await store.verifyAgentCredential('node-a','wrong-secret');
assert.equal(rejectedCredential.ok,true); assert.equal(rejectedCredential.valid,false);
assert.ok(calls.some(call=>call.url.includes('/node_agent_credentials')));
const jobList=await store.listJobs({nodeId:'node-a'});
assert.equal(jobList.ok,true); assert.deepEqual(jobList.jobs,[]);
assert.ok(calls.some(call=>call.url.includes('/rpc/claim_node_job')));
assert.ok(calls.some(call=>call.url.includes('/node_jobs')));

console.log('supabase node store adapter tests passed');
