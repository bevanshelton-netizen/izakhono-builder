import assert from 'node:assert/strict';
import { createSupabaseNodeStore } from './services/supabase-node-store.mjs';

const unavailable = createSupabaseNodeStore({ url: '', key: '' });
assert.equal(unavailable.contract.available, false);
assert.equal((await unavailable.read('node-a')).reason, 'supabase_node_store_not_configured');

const calls = [];
const fetchImpl = async (url, options = {}) => {
  calls.push({ url, method: options.method || 'GET', body: options.body || null, redirect:options.redirect });
  if (!options.method || options.method === 'GET') {
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (String(url).includes('/rpc/commit_node_control_state')) return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
  return new Response('', { status: 201 });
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
assert.ok(calls[1].url.includes('health_evidence_verified=eq.true'));
assert.ok(calls[1].url.includes('security_evidence_verified=eq.true'));


const committed = await store.commitStateAndEvent(
  { node_id:'node-a', environment:'production', state:'ready', health:'healthy', security_posture:'ready', health_evidence_verified:true, security_evidence_verified:true },
  { node_id:'node-a', event_type:'node.registered', correlation_id:'atomic-1', payload:{ source:'test' } }
);
assert.equal(committed.ok, true);
assert.equal(committed.sideEffects, true);
const commitBody = JSON.parse(calls.at(-1).body);
assert.equal(commitBody.p_node.health_evidence_verified, true);
assert.equal(commitBody.p_node.security_evidence_verified, true);
const rpcCall = calls.at(-1);
assert.equal(rpcCall.url, 'https://example.supabase.co/rest/v1/rpc/commit_node_control_state');
assert.equal(rpcCall.method, 'POST');

const upsert = await store.upsert({
  node_id: 'node-a',
  environment: 'production',
  capabilities: ['izakhono-one'],
  runtime_version: 'node-24',
  state: 'ready',
  health: 'healthy',
  security_posture: 'ready',
  health_evidence_verified: true,
  security_evidence_verified: true
});
assert.equal(upsert.ok, true);
assert.equal(upsert.node.node_id, 'node-a');
assert.equal(upsert.node.health_evidence_verified, true);
assert.equal(upsert.node.security_evidence_verified, true);

const event = await store.appendEvent({
  node_id: 'node-a',
  event_type: 'node.ready',
  correlation_id: 'test-correlation',
  payload: { revision: 'abc' }
});
assert.equal(event.ok, true);
assert.deepEqual(calls.map(call => call.method), ['GET', 'GET', 'POST', 'POST', 'POST']);
assert.ok(calls.every(call=>call.redirect==='error'),'Supabase requests must reject redirects');


const beforeRejectedConfigs=calls.length;
for (const config of [
  {url:'http://example.supabase.co',key:'secret'},
  {url:'https://user:password@example.supabase.co',key:'secret'},
  {url:'https://example.supabase.co/untrusted-path',key:'secret'},
  {url:'https://example.supabase.co?next=https://attacker.example',key:'secret'},
  {url:'https://example.supabase.co',key:'secret',schema:'public'}
]) {
  const rejected=createSupabaseNodeStore({...config,fetchImpl});
  assert.equal(rejected.contract.available,false);
  assert.equal((await rejected.read('node-a')).ok,false);
}
assert.equal(calls.length,beforeRejectedConfigs,'invalid Supabase origins/schemas must never receive the service-role key');

console.log('supabase node store adapter tests passed');
