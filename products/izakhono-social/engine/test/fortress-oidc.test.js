import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  clearFortressJwksCacheForTests,
  FortressOidcError,
  verifyFortressAccessToken,
  verifyFortressReviewerToken,
  verifyFortressIdToken,
  verifyFortressLiveSession,
} from '../src/fortress-oidc.js';

const issuer='https://fortress.example.test';
const audience='connecta-appeals-api';
const clientId='fortress_connecta_test';
const jwksUrl=issuer+'/.well-known/jwks.json';
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const exported=publicKey.export({format:'jwk'});
const jwk={kty:'RSA',n:exported.n,e:exported.e,kid:'fortress-test-key',use:'sig',alg:'RS256',key_ops:['verify']};
const now=Math.floor(Date.now()/1000);
const fetchImpl=async()=>({ok:true,json:async()=>({keys:[jwk]})});

function makeToken(overrides={},headerOverrides={}){
  const header=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT',kid:jwk.kid,...headerOverrides})).toString('base64url');
  const claims={
    iss:issuer,aud:audience,client_id:clientId,token_use:'access',
    sub:'immutable-subject-123',jti:'access-jti-123',
    iat:now,exp:now+300,auth_time:now,
    acr:'urn:fortress:loa:2',amr:['pwd','otp'],
    scope:'openid connecta.appeals.read connecta.appeals.decide',
    ...overrides,
  };
  const payload=Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signingInput=header+'.'+payload;
  return signingInput+'.'+sign('RSA-SHA256',Buffer.from(signingInput),privateKey).toString('base64url');
}

const options={issuer,audience,clientId,jwksUrl,fetchImpl,now};

test('accepts FORTRESS RS256 token with dedicated audience, client, fresh OTP and reviewer scopes',async()=>{
  clearFortressJwksCacheForTests();
  const identity=await verifyFortressAccessToken(makeToken(),options);
  assert.equal(identity.issuer,issuer);
  assert.equal(identity.subject,'immutable-subject-123');
  assert.equal(identity.principal,issuer+'|immutable-subject-123');
  assert.ok(identity.scopes.includes('connecta.appeals.read'));
  assert.ok(identity.scopes.includes('connecta.appeals.decide'));
});

test('rejects wrong issuer, audience, client and non-access token types',async()=>{
  for(const claims of [
    {iss:'https://untrusted.example.test'},
    {aud:'another-api'},
    {client_id:'another-client'},
    {token_use:'id'},
  ]){
    clearFortressJwksCacheForTests();
    await assert.rejects(()=>verifyFortressAccessToken(makeToken(claims),options),e=>e instanceof FortressOidcError&&e.status===401);
  }
});

test('rejects expired, overlong, future-issued and stale-authentication tokens',async()=>{
  for(const claims of [
    {exp:now-100},
    {exp:now+2000},
    {iat:now+120,exp:now+300},
    {auth_time:now-601},
  ]){
    clearFortressJwksCacheForTests();
    await assert.rejects(()=>verifyFortressAccessToken(makeToken(claims),options),e=>e instanceof FortressOidcError&&e.status===401);
  }
});

test('rejects missing OTP assurance and invalid signatures',async()=>{
  clearFortressJwksCacheForTests();
  await assert.rejects(()=>verifyFortressAccessToken(makeToken({amr:['pwd']}),options),e=>e instanceof FortressOidcError&&e.status===401);
  const token=makeToken();
  const parts=token.split('.');
  parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1);
  await assert.rejects(()=>verifyFortressAccessToken(parts.join('.'),options),e=>e instanceof FortressOidcError&&e.status===401);
});

test('refreshes JWKS once when an unknown kid may be a rotated key',async()=>{
  clearFortressJwksCacheForTests();
  let calls=0;
  const rotatingFetch=async()=>{calls+=1;return {ok:true,json:async()=>({keys:[jwk]})};};
  const token=makeToken({}, {kid:'unknown-kid'});
  await assert.rejects(()=>verifyFortressAccessToken(token,{...options,fetchImpl:rotatingFetch}),e=>e instanceof FortressOidcError&&e.status===401);
  assert.equal(calls,2);
});

test('fails closed when JWKS is unavailable or contains private key material',async()=>{
  clearFortressJwksCacheForTests();
  await assert.rejects(()=>verifyFortressAccessToken(makeToken(),{...options,fetchImpl:async()=>{throw new Error('offline');}}),e=>e instanceof FortressOidcError&&e.status===503);
  clearFortressJwksCacheForTests();
  await assert.rejects(()=>verifyFortressAccessToken(makeToken(),{...options,fetchImpl:async()=>({ok:true,json:async()=>({keys:[{...jwk,d:'private'}]})})}),e=>e instanceof FortressOidcError&&e.status===503);
});


test('enforces separate FORTRESS queue-read and appeal-decision scopes',async()=>{
  clearFortressJwksCacheForTests();
  const readOnly=makeToken({scope:'openid connecta.appeals.read'});
  const readIdentity=await verifyFortressReviewerToken(readOnly,'appeal-queue',options);
  assert.ok(readIdentity.scopes.includes('connecta.appeals.read'));
  await assert.rejects(()=>verifyFortressReviewerToken(readOnly,'appeal-decision',options),e=>e instanceof FortressOidcError&&e.status===403);
  clearFortressJwksCacheForTests();
  const decisionOnly=makeToken({scope:'openid connecta.appeals.decide'});
  const decisionIdentity=await verifyFortressReviewerToken(decisionOnly,'appeal-decision',options);
  assert.ok(decisionIdentity.scopes.includes('connecta.appeals.decide'));
  await assert.rejects(()=>verifyFortressReviewerToken(decisionOnly,'appeal-queue',options),e=>e instanceof FortressOidcError&&e.status===403);
});


test('validates FORTRESS ID-token audience, nonce and OTP assurance',async()=>{
  clearFortressJwksCacheForTests();
  const nonce='connecta-login-nonce-123';
  const header=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT',kid:jwk.kid})).toString('base64url');
  const claims={iss:issuer,aud:clientId,sub:'immutable-subject-123',jti:'id-jti-123',iat:now,exp:now+300,auth_time:now,nonce,acr:'urn:fortress:loa:2',amr:['pwd','otp']};
  const payload=Buffer.from(JSON.stringify(claims)).toString('base64url');
  const input=header+'.'+payload;
  const idToken=input+'.'+sign('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url');
  const identity=await verifyFortressIdToken(idToken,{issuer,clientId,nonce,jwksUrl,fetchImpl,now});
  assert.equal(identity.subject,'immutable-subject-123');
  await assert.rejects(()=>verifyFortressIdToken(idToken,{issuer,clientId,nonce:'wrong-nonce',jwksUrl,fetchImpl,now}),e=>e instanceof FortressOidcError&&e.status===401);
  await assert.rejects(()=>verifyFortressIdToken(idToken,{issuer,clientId:'wrong-client',nonce,jwksUrl,fetchImpl,now}),e=>e instanceof FortressOidcError&&e.status===401);
});


test('requires live FORTRESS userinfo to confirm active subject and scope grants',async()=>{
  const identity={subject:'immutable-subject-123'};
  const live=await verifyFortressLiveSession('signed-access-token',identity,{
    issuer,userInfoUrl:issuer+'/oauth/userinfo',fetchImpl:async(url,init)=>({
      ok:true,status:200,json:async()=>({sub:'immutable-subject-123'}),
    }),
  });
  assert.equal(live.sub,identity.subject);
  await assert.rejects(()=>verifyFortressLiveSession('signed-access-token',identity,{
    issuer,userInfoUrl:issuer+'/oauth/userinfo',fetchImpl:async()=>({ok:false,status:401,json:async()=>({})}),
  }),e=>e instanceof FortressOidcError&&e.status===401);
  await assert.rejects(()=>verifyFortressLiveSession('signed-access-token',identity,{
    issuer,userInfoUrl:issuer+'/oauth/userinfo',fetchImpl:async()=>({ok:true,status:200,json:async()=>({sub:'different-subject'})}),
  }),e=>e instanceof FortressOidcError&&e.status===401);
  await assert.rejects(()=>verifyFortressLiveSession('signed-access-token',identity,{
    issuer,userInfoUrl:issuer+'/oauth/userinfo',fetchImpl:async()=>({ok:false,status:503,json:async()=>({})}),
  }),e=>e instanceof FortressOidcError&&e.status===503);
});

test('requires explicit issuer, audience and client configuration',async()=>{
  await assert.rejects(()=>verifyFortressAccessToken(makeToken(),{fetchImpl}),e=>e instanceof FortressOidcError&&e.status===503);
});
