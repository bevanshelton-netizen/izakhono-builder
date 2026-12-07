import assert from 'node:assert/strict';
import { createSupabaseOwnerAuthenticator } from './services/supabase-owner-auth.mjs';

const ownerId='4c9f53a0-6c0b-4d2a-a3b4-7f9d7a123456';
const nowSeconds=2_000_000_000;
const now=()=>nowSeconds*1000;
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const makeToken=(overrides={})=>{
  const header=encode({alg:'HS256',typ:'JWT'});
  const claims=encode({
    iss:'https://yfawrenhudjomhnglfhq.supabase.co/auth/v1',
    aud:'authenticated',
    role:'authenticated',
    sub:ownerId,
    iat:nowSeconds-60,
    exp:nowSeconds+3540,
    ...overrides
  });
  return header+'.'+claims+'.test-signature';
};
let calls=0;
let mode='owner';
const validToken=makeToken();
const auth=createSupabaseOwnerAuthenticator({
  url:'https://yfawrenhudjomhnglfhq.supabase.co',
  serviceRoleKey:'test-service-role-key',
  allowedOwnerIds:ownerId+',another-owner-id',
  clock:now,
  fetchImpl:async(url,options)=>{
    calls++;
    assert.equal(url,'https://yfawrenhudjomhnglfhq.supabase.co/auth/v1/user');
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.apikey,'test-service-role-key');
    assert.equal(options.headers.authorization,'Bearer '+validToken);
    const user=mode==='owner'?{id:ownerId,is_anonymous:false}:mode==='other'?{id:'not-allowlisted',is_anonymous:false}:mode==='anonymous'?{id:ownerId,is_anonymous:true}:mode==='mismatched-sub'?{id:'another-owner-id',is_anonymous:false}:null;
    return {ok:mode!=='http-error',text:async()=>JSON.stringify(user)};
  }
});
assert.equal(auth.contract.configured,true);
assert.equal(auth.contract.token_issuer,'https://yfawrenhudjomhnglfhq.supabase.co/auth/v1');
assert.equal(auth.contract.token_audience,'authenticated');
assert.equal(auth.contract.max_token_age_seconds,3600);
let principal=await auth.authenticate({authorization:'Bearer '+validToken});
assert.deepEqual(principal,{id:ownerId,role:'owner',authenticated:true,verified:true,identity_provider:'supabase-auth'});
mode='other';
assert.equal(await auth.authenticate({authorization:'Bearer '+validToken}),null);
mode='anonymous';
assert.equal(await auth.authenticate({authorization:'Bearer '+validToken}),null);
mode='mismatched-sub';
assert.equal(await auth.authenticate({authorization:'Bearer '+validToken}),null);
mode='http-error';
assert.equal(await auth.authenticate({authorization:'Bearer '+validToken}),null);

const callsBefore=calls;
assert.equal(await auth.authenticate({authorization:'Basic invalid'}),null);
assert.equal(calls,callsBefore);
assert.equal(await auth.authenticate({authorization:'Bearer '+'x'.repeat(8193)}),null);
assert.equal(calls,callsBefore);

for(const invalidClaims of [
  {iss:'https://attacker.example/auth/v1'},
  {aud:'anon'},
  {role:'service_role'},
  {exp:nowSeconds-1},
  {iat:nowSeconds+31},
  {exp:nowSeconds+7200},
  {sub:'not-an-owner'}
]) {
  assert.equal(await auth.authenticate({authorization:'Bearer '+makeToken(invalidClaims)}),null);
}
assert.equal(calls,callsBefore,'invalid JWT claims must be rejected before calling Supabase Auth');

const unconfigured=createSupabaseOwnerAuthenticator({
  url:'https://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:'',
  fetchImpl:async()=>{throw new Error('must_not_fetch');}
});
assert.equal(unconfigured.contract.configured,false);
assert.equal(await unconfigured.authenticate({authorization:'Bearer '+validToken}),null);
const insecure=createSupabaseOwnerAuthenticator({
  url:'http://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:ownerId
});
assert.equal(insecure.contract.configured,false);
console.log('NODE01 Supabase-verified owner identity tests: PASS');
