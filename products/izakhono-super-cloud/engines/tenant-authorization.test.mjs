import test from 'node:test';
import assert from 'node:assert/strict';
import { createTenantAuthorization } from './tenant-authorization.mjs';

const NOW = Date.parse('2026-11-29T18:00:00.000Z');
const ISSUER = 'https://fortress.izakhono.internal';
const AUDIENCE = 'izakhono-super-cloud';
const owner = {
  id:'principal-01', tenantId:'tenant-alpha', role:'OWNER', active:true
};
const identity = (principal = owner, overrides = {}) => ({
  valid:true, verified:true, issuer:ISSUER, audience:AUDIENCE,
  expiresAt:Math.floor(NOW/1000)+600, principal, ...overrides
});
const request = (token='valid', body={}) => new Request('https://super-cloud.internal/v1/tenant/workloads', {
  method:'POST',
  headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},
  body:JSON.stringify(body)
});
function policy({ resolved = identity(), audit = async()=>{}, resolver = async()=>resolved } = {}) {
  return createTenantAuthorization({
    resolveIdentity:resolver, appendAudit:audit, issuer:ISSUER, audience:AUDIENCE, now:()=>NOW
  });
}

test('tenant create scope comes only from the verified principal, never the request body', async()=>{
  const auth=policy();
  const result=await auth.authorizeCreate(request('valid',{tenantId:'tenant-victim'}));
  assert.equal(result.ok,true);
  assert.equal(result.tenantId,'tenant-alpha');
});

test('rejects missing and malformed bearer credentials',async()=>{
  const auth=policy();
  for(const authorization of [undefined,'Basic valid','Bearer','Bearer token with-spaces']) {
    const headers=authorization===undefined?{}:{authorization};
    const req=new Request('https://super-cloud.internal/v1/tenant/workloads',{headers});
    const result=await auth.authenticate(req);
    assert.equal(result.ok,false);
    assert.equal(result.status,401);
  }
});

test('rejects unverified, wrong issuer, wrong audience, inactive and expired identities',async()=>{
  const invalid=[
    identity(owner,{verified:false}),
    identity(owner,{issuer:'https://attacker.invalid'}),
    identity(owner,{audience:'izakhono-creator'}),
    identity({...owner,active:false}),
    identity(owner,{expiresAt:Math.floor(NOW/1000)})
  ];
  for(const candidate of invalid) {
    const result=await policy({resolved:candidate}).authenticate(request());
    assert.equal(result.ok,false);
    assert.equal(result.status,401);
  }
});

test('cross-tenant workload and plan actions are consistently hidden and audited',async()=>{
  const events=[];
  const auth=policy({audit:async event=>events.push(event)});
  const actions=['workload:read','workload:stop','workload:cancel','workload:logs','plan:read'];
  for(const action of actions) {
    const result=await auth.authorizeResource(request(),{
      action, resource:{id:'resource-beta',tenantId:'tenant-beta'}
    });
    assert.equal(result.ok,false,action);
    assert.equal(result.status,404,action);
    assert.equal(result.error,'tenant_resource_not_found',action);
  }
  assert.equal(events.length,actions.length);
  assert.ok(events.every(event=>event.outcome==='denied'&&event.reason==='cross_tenant_access_denied'));
  assert.ok(events.every(event=>event.tenantId==='tenant-alpha'));
});

test('same-tenant resources are allowed only for actions permitted by the principal role',async()=>{
  const auth=policy();
  const resource={id:'workload-alpha',tenantId:'tenant-alpha'};
  for(const action of ['workload:read','workload:stop','workload:cancel','workload:logs','plan:read']) {
    const result=await auth.authorizeResource(request(),{action,resource});
    assert.equal(result.ok,true,action);
  }
  const viewer=policy({resolved:identity({...owner,role:'VIEWER'})});
  const denied=await viewer.authorizeResource(request(),{action:'workload:stop',resource});
  assert.equal(denied.ok,false);
  assert.equal(denied.status,403);
});

test('unknown actions and untrusted resource records fail closed',async()=>{
  const auth=policy();
  assert.equal((await auth.authorizeResource(request(),{action:'admin:all',resource:{id:'x',tenantId:'tenant-alpha'}})).status,400);
  assert.equal((await auth.authorizeResource(request(),{action:'workload:read',resource:{id:'x',tenantId:''}})).status,404);
});

test('audit persistence failure blocks both allowed and denied decisions',async()=>{
  const auth=policy({audit:async()=>{throw new Error('audit store offline')}});
  const allowed=await auth.authorizeCreate(request());
  assert.equal(allowed.ok,false);
  assert.equal(allowed.status,503);
  const denied=await auth.authorizeResource(request(),{
    action:'workload:read',resource:{id:'foreign',tenantId:'tenant-beta'}
  });
  assert.equal(denied.ok,false);
  assert.equal(denied.status,503);
});

test('identity-provider outage fails closed without leaking the bearer token to audit',async()=>{
  const events=[];
  const auth=policy({audit:async event=>events.push(event),resolver:async()=>{throw new Error('identity offline')}});
  const result=await auth.authenticate(request('secret-token'));
  assert.equal(result.ok,false);
  assert.equal(result.status,401);
  assert.ok(events.length>0);
  assert.equal(JSON.stringify(events).includes('secret-token'),false);
});

test('accepts Node HTTP request header shape used by the gateway server',async()=>{
  const auth=policy();
  const result=await auth.authenticate({headers:{authorization:'Bearer valid'}});
  assert.equal(result.ok,true);
  assert.equal(result.principal.tenantId,'tenant-alpha');
});
