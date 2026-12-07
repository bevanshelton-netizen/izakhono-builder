import assert from 'node:assert/strict';
import { createSupabaseOwnerAuthenticator } from './services/supabase-owner-auth.mjs';

const ownerId='4c9f53a0-6c0b-4d2a-a3b4-7f9d7a123456';
const sessionId='2b6b9f4c-5a1e-4d3a-9c20-3e5a7f8b9c10';
const payload=Buffer.from(JSON.stringify({session_id:sessionId})).toString('base64url');
const token='header.'+payload+'.signature';
let calls=0;
let mode='owner';
const auth=createSupabaseOwnerAuthenticator({
  url:'https://yfawrenhudjomhnglfhq.supabase.co',
  serviceRoleKey:'test-service-role-key',
  allowedOwnerIds:ownerId+',another-owner-id',
  fetchImpl:async(url,options)=>{
    calls++;
    assert.equal(options.redirect,'error');
    if(url.endsWith('/auth/v1/user')){
      assert.equal(options.method,'GET');
      assert.equal(options.headers.apikey,'test-service-role-key');
      assert.equal(options.headers.authorization,'Bearer '+token);
      const user=mode==='owner'||mode==='session-revoked'?{id:ownerId,is_anonymous:false}:mode==='other'?{id:'not-allowlisted',is_anonymous:false}:mode==='anonymous'?{id:ownerId,is_anonymous:true}:null;
      return {ok:mode!=='http-error',text:async()=>JSON.stringify(user)};
    }
    assert.equal(url,'https://yfawrenhudjomhnglfhq.supabase.co/rest/v1/rpc/validate_owner_session');
    assert.equal(options.method,'POST');
    assert.equal(options.headers.authorization,'Bearer test-service-role-key');
    assert.equal(options.headers['accept-profile'],'one');
    assert.equal(options.headers['content-profile'],'one');
    assert.deepEqual(JSON.parse(options.body),{p_session_id:sessionId,p_user_id:ownerId});
    if(mode==='session-revoked')return {ok:true,text:async()=>'false'};
    if(mode==='rpc-error')return {ok:false,text:async()=>'{}'};
    return {ok:true,text:async()=>'true'};
  }
});
assert.equal(auth.contract.configured,true);
assert.equal(auth.contract.session_validation,'required-live-auth-session');
let principal=await auth.authenticate({authorization:'Bearer '+token});
assert.deepEqual(principal,{id:ownerId,session_id:sessionId,role:'owner',authenticated:true,verified:true,session_verified:true,identity_provider:'supabase-auth'});
mode='other';
assert.equal(await auth.authenticate({authorization:'Bearer '+token}),null);
mode='anonymous';
assert.equal(await auth.authenticate({authorization:'Bearer '+token}),null);
mode='http-error';
assert.equal(await auth.authenticate({authorization:'Bearer '+token}),null);
mode='session-revoked';
assert.equal(await auth.authenticate({authorization:'Bearer '+token}),null);
mode='rpc-error';
assert.equal(await auth.authenticate({authorization:'Bearer '+token}),null);
const callsBefore=calls;
assert.equal(await auth.authenticate({authorization:'Basic invalid'}),null);
assert.equal(await auth.authenticate({authorization:'Bearer '+'x'.repeat(8193)}),null);
assert.equal(await auth.authenticate({authorization:'Bearer header.e30.signature'}),null);
assert.equal(calls,callsBefore);

const unconfigured=createSupabaseOwnerAuthenticator({
  url:'https://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:'',
  fetchImpl:async()=>{throw new Error('must_not_fetch');}
});
assert.equal(unconfigured.contract.configured,false);
assert.equal(await unconfigured.authenticate({authorization:'Bearer '+token}),null);
const insecure=createSupabaseOwnerAuthenticator({
  url:'http://example.supabase.co',serviceRoleKey:'key',allowedOwnerIds:ownerId
});
assert.equal(insecure.contract.configured,false);
console.log('NODE01 Supabase owner identity + live session revocation tests: PASS');
