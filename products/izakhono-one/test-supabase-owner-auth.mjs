import assert from 'node:assert/strict';
import { createSupabaseOwnerAuthenticator } from './services/supabase-owner-auth.mjs';

const ownerId='4c9f53a0-6c0b-4d2a-a3b4-7f9d7a123456';
const sessionId='2b6b9f4c-5a1e-4d3a-9c20-3e5a7f8b9c10';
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
    session_id:sessionId,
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
  sessionIdleTimeoutSeconds:300,
  clock:now,
  fetchImpl:async(url,options)=>{
    calls++;
    assert.equal(options.redirect,'error');
    if(url==='https://yfawrenhudjomhnglfhq.supabase.co/auth/v1/user') {
      assert.equal(options.method,'GET');
      assert.equal(options.headers.apikey,'test-service-role-key');
      assert.equal(options.headers.authorization,'Bearer '+validToken);
      const user=mode==='owner'||mode==='session-inactive'||mode==='session-idle-expired'||mode==='session-http-error'
        ?{id:ownerId,is_anonymous:false}
        :mode==='other'?{id:'not-allowlisted',is_anonymous:false}
        :mode==='anonymous'?{id:ownerId,is_anonymous:true}
        :mode==='mismatched-sub'?{id:'another-owner-id',is_anonymous:false}
        :null;
      return {ok:mode!=='http-error',text:async()=>JSON.stringify(user)};
    }
    assert.equal(url,'https://yfawrenhudjomhnglfhq.supabase.co/rest/v1/rpc/validate_owner_session');
    assert.equal(options.method,'POST');
    assert.equal(options.headers.apikey,'test-service-role-key');
    assert.equal(options.headers.authorization,'Bearer test-service-role-key');
    assert.equal(options.headers['accept-profile'],'one');
    assert.equal(options.headers['content-profile'],'one');
    assert.deepEqual(JSON.parse(options.body),{p_session_id:sessionId,p_user_id:ownerId,p_idle_timeout_seconds:300});
    if(mode==='session-http-error')return {ok:false,text:async()=>'false'};
    return {ok:true,text:async()=>['session-inactive','session-idle-expired'].includes(mode)?'false':'true'};
  }
});
assert.equal(auth.contract.configured,true);
assert.equal(auth.contract.token_issuer,'https://yfawrenhudjomhnglfhq.supabase.co/auth/v1');
assert.equal(auth.contract.token_audience,'authenticated');
assert.equal(auth.contract.max_token_age_seconds,3600);
assert.equal(auth.contract.session_idle_timeout_seconds,300);
assert.equal(auth.contract.session_validation,'required-live-auth-session');
assert.equal(auth.contract.session_validation_rpc,'one.validate_owner_session');
let principal=await auth.authenticate({authorization:'Bearer '+validToken});
assert.deepEqual(principal,{id:ownerId,session_id:sessionId,role:'owner',authenticated:true,verified:true,session_verified:true,identity_provider:'supabase-auth'});

for(const invalidMode of ['other','anonymous','mismatched-sub','http-error','session-inactive','session-idle-expired','session-http-error']) {
  mode=invalidMode;
  assert.equal(await auth.authenticate({authorization:'Bearer '+validToken}),null);
}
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
  {sub:'not-an-owner'},
  {session_id:'not-a-session-uuid'}
]) {
  assert.equal(await auth.authenticate({authorization:'Bearer '+makeToken(invalidClaims)}),null);
}
assert.equal(calls,callsBefore,'invalid claims must be rejected before external calls');

const unconfigured=createSupabaseOwnerAuthenticator({
  url:'https://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:'',
  fetchImpl:async()=>{throw new Error('must_not_fetch');}
});
assert.equal(unconfigured.contract.configured,false);
assert.equal(await unconfigured.authenticate({authorization:'Bearer '+validToken}),null);
const insecure=createSupabaseOwnerAuthenticator({
  url:'http://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:ownerId,sessionIdleTimeoutSeconds:0
});
assert.equal(insecure.contract.configured,false);
const missingIdleTimeout=createSupabaseOwnerAuthenticator({
  url:'https://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:ownerId
});
assert.equal(missingIdleTimeout.contract.configured,false);
const explicitNoIdleTimeout=createSupabaseOwnerAuthenticator({
  url:'https://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:ownerId,sessionIdleTimeoutSeconds:0
});
assert.equal(explicitNoIdleTimeout.contract.configured,true);
const invalidIdleTimeout=createSupabaseOwnerAuthenticator({
  url:'https://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:ownerId,sessionIdleTimeoutSeconds:-1
});
assert.equal(invalidIdleTimeout.contract.configured,false);
console.log('NODE01 Supabase owner identity + live session revocation tests: PASS');
