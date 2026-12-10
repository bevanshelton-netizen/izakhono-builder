import assert from 'node:assert/strict';
import { createSupabaseNodeAttestationStore } from './services/supabase-node-attestation-store.mjs';

const calls=[];
const fetchImpl=async (url,options={})=>{
  calls.push({url,options});
  const name=url.split('/').pop();
  const bodies={
    create_node_attestation_challenge:{challenge_id:'00000000-0000-4000-8000-000000000001'},
    read_node_attestation_challenge:{challenge_id:'00000000-0000-4000-8000-000000000001',nonce:'n',used_at:null},
    get_active_node_attestation_key:{key_id:'key-1',status:'active',public_key_pem:'pem',fingerprint:'fp'},
    commit_verified_node_attestation:{ok:true,node_id:'NODE01'},
    enroll_node_attestation_key:{ok:true,key_id:'key-1'},
    rotate_node_attestation_key:{ok:true,key_id:'key-2'},
    revoke_node_attestation_key:{ok:true,key_id:'key-2'}
  };
  return {ok:true,status:200,text:async()=>JSON.stringify(bodies[name]??null)};
};
const store=createSupabaseNodeAttestationStore({url:'https://example.supabase.co',key:'test-service-role-key',fetchImpl});
assert.equal(store.contract.attestationDurable,true);
assert.equal(store.contract.challengeConsumption,'atomic');
assert.equal((await store.createChallenge({challenge_id:'c'})).ok,true);
assert.equal((await store.readChallenge('00000000-0000-4000-8000-000000000001')).challenge.nonce,'n');
const key=await store.getActiveNodeKey('NODE01','key-1');
assert.equal(key.key.active,true);
assert.equal((await store.commitVerifiedAttestation({challenge_id:'c'})).ok,true);
assert.equal((await store.enrollKey({key_id:'key-1',metadata:{actor_id:'owner-01',authorization_policy:'FORTRESS',authorization_action:'manage'}})).ok,true);
assert.equal((await store.rotateKey('key-1',{key_id:'key-2',metadata:{actor_id:'owner-01',authorization_policy:'FORTRESS',authorization_action:'manage'}})).ok,true);
assert.equal((await store.revokeKey('key-2','owner-uuid')).ok,true);
assert.equal(calls.length,7);
assert.ok(calls.every(call=>call.options.method==='POST'));
assert.ok(calls.every(call=>call.options.redirect==='error'),'attestation RPC requests must reject redirects');
assert.ok(calls.every(call=>call.options.headers['content-profile']==='one'));
assert.ok(calls.every(call=>call.options.headers.authorization==='Bearer test-service-role-key'));
assert.deepEqual(JSON.parse(calls[4].options.body).p_key.metadata,{actor_id:'owner-01',authorization_policy:'FORTRESS',authorization_action:'manage'});
assert.deepEqual(JSON.parse(calls[5].options.body).p_key.metadata,{actor_id:'owner-01',authorization_policy:'FORTRESS',authorization_action:'manage'});
assert.equal(JSON.parse(calls.at(-1).options.body).p_actor_id,'owner-uuid');

const badId=await store.readChallenge('not-a-uuid');
assert.equal(badId.ok,false);
assert.equal(calls.length,7);

const unavailable=createSupabaseNodeAttestationStore({url:'',key:'',fetchImpl});
assert.equal((await unavailable.createChallenge({})).ok,false);
assert.equal(unavailable.contract.available,false);

const failing=createSupabaseNodeAttestationStore({
  url:'https://example.supabase.co',key:'x',
  fetchImpl:async()=>({ok:false,status:500,text:async()=>'{"message":"internal"}'})
});
const failure=await failing.commitVerifiedAttestation({});
assert.equal(failure.ok,false);
assert.equal(failure.status,500);

const beforeRejectedConfigs=calls.length;
for (const config of [
  {url:'http://example.supabase.co',key:'secret'},
  {url:'https://user:password@example.supabase.co',key:'secret'},
  {url:'https://example.supabase.co/untrusted-path',key:'secret'},
  {url:'https://example.supabase.co?next=https://attacker.example',key:'secret'},
  {url:'https://example.supabase.co',key:'secret',schema:'public'}
]) {
  const rejected=createSupabaseNodeAttestationStore({...config,fetchImpl});
  assert.equal(rejected.contract.available,false);
  assert.equal((await rejected.createChallenge({})).ok,false);
}
assert.equal(calls.length,beforeRejectedConfigs,'invalid Supabase origins/schemas must never receive the service-role key');

console.log('supabase-node-attestation-store: all tests passed');
