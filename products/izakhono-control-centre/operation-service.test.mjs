import test from 'node:test';
import assert from 'node:assert/strict';
import { createOperationService } from './operation-service.mjs';

const envelope = () => ({ operationId:'op_12345678', idempotencyKey:'idem-123', action:'service.restart', environment:'staging', productId:'product-a', requestedBy:'untrusted-client-value', parameters:{service:'web'}, createdAt:'2026-11-30T00:00:00.000Z', expiresAt:'2026-12-01T00:00:00.000Z' });
function fixture({decision='REQUIRE_APPROVAL', approval={valid:true,operationId:'op_12345678',approverSubject:'approver-2',policyDecision:'ALLOW',policyReference:'policy-v1',approvalReference:'apr_verified_01'}}={}) {
  const items=new Map();
  const store={
    async createDraft(value) { const operation={...value,state:'DRAFT',mutating:true,requiresApproval:true}; items.set(value.operationId,operation); return {ok:true,created:true,operation}; },
    async get(id) { return items.get(id) ?? null; },
    async transition(id,next,trust={}) { const current=items.get(id); if(!current) return {ok:false,error:'operation_not_found'}; const operation={...current,...trust,state:next}; items.set(id,operation); return {ok:true,operation}; }
  };
  const service=createOperationService({store,resolveRequester:async context=>context?.identity ?? null,evaluatePolicy:async()=>({decision,policyReference:'policy-v1'}),verifyApproval:async()=>approval});
  return {service,items};
}
const context={identity:{status:'active',subject:'owner-1',role:'owner'}};
const independentApprover={identity:{status:'active',subject:'approver-2',role:'approver'}};

test('requires authenticated requester and overwrites client actor',async()=>{
  const {service,items}=fixture();
  assert.equal((await service.submit(envelope(),{})).error,'authenticated_requester_required');
  const result=await service.submit(envelope(),context);
  assert.equal(result.ok,true); assert.equal(items.get('op_12345678').requestedBy,'owner-1');
});

test('mutating operation waits for approval; invalid approval cannot release it',async()=>{
  const {service,items}=fixture(); await service.submit(envelope(),context);
  const evaluated=await service.evaluate('op_12345678',context);
  assert.equal(evaluated.awaitingApproval,true); assert.equal(items.get('op_12345678').state,'AWAITING_APPROVAL');
  const denied=fixture({approval:{valid:false}}); await denied.service.submit(envelope(),context); await denied.service.evaluate('op_12345678',context);
  assert.equal((await denied.service.approve('op_12345678',{},independentApprover)).error,'approval_not_verified');
  assert.equal(denied.items.get('op_12345678').state,'AWAITING_APPROVAL');
});

test('requires a distinct verified approver and persists approval provenance',async()=>{
  const {service,items}=fixture(); await service.submit(envelope(),context); await service.evaluate('op_12345678',context);
  assert.equal((await service.approve('op_12345678',{opaque:'proof'},context)).error,'four_eyes_approval_required');
  const result=await service.approve('op_12345678',{opaque:'proof'},independentApprover);
  assert.equal(result.ok,true); assert.equal(result.operation.state,'READY');
  assert.equal(result.operation.approvalReference,'apr_verified_01');
  assert.equal(result.operation.approvedBy,'approver-2');
  assert.equal(result.operation.policyReference,'policy-v1');
  assert.equal(typeof service.transition,'undefined'); assert.equal(typeof service.execute,'undefined');
});

test('rejects approval proof bound to another operation or approver',async()=>{
  const wrong=fixture({approval:{valid:true,operationId:'op_other_123456',approverSubject:'someone-else',policyDecision:'ALLOW',policyReference:'policy-v1',approvalReference:'apr_1'}});
  await wrong.service.submit(envelope(),context); await wrong.service.evaluate('op_12345678',context);
  assert.equal((await wrong.service.approve('op_12345678',{},independentApprover)).error,'approval_not_verified');
  assert.equal(wrong.items.get('op_12345678').state,'AWAITING_APPROVAL');
});

test('policy denial fails closed and no executor is exposed',async()=>{
  const {service,items}=fixture({decision:'DENY'}); await service.submit(envelope(),context);
  const result=await service.evaluate('op_12345678',context);
  assert.equal(result.error,'policy_denied'); assert.equal(items.get('op_12345678').state,'FAILED');
  assert.equal(typeof service.execute,'undefined');
});

test('policy decisions without a trusted reference fail closed',async()=>{
  const {service,items}=fixture({decision:'ALLOW'});
  const invalid=createOperationService({
    store:{createDraft:async value=>{items.set(value.operationId,{...value,state:'DRAFT',mutating:false,requiresApproval:false});return {ok:true};},get:async id=>items.get(id),transition:async(id,state)=>{const op=items.get(id);op.state=state;return {ok:true,operation:op};}},
    resolveRequester:async c=>c?.identity ?? null,evaluatePolicy:async()=>({decision:'ALLOW'}),verifyApproval:async()=>({valid:false})
  });
  await invalid.submit(envelope(),context);
  assert.equal((await invalid.evaluate('op_12345678',context)).error,'policy_decision_invalid');
  assert.equal(items.get('op_12345678').state,'FAILED');
  assert.equal(typeof service.execute,'undefined');
});

test('constructor requires trusted dependencies',()=>assert.throws(()=>createOperationService({}),/TRUSTED_OPERATION_STORE_REQUIRED/));

test('unrelated requester cannot inspect or advance another requester operation',async()=>{
  const {service}=fixture(); await service.submit(envelope(),context);
  const stranger={identity:{status:'active',subject:'customer-2',role:'customer'}};
  assert.equal((await service.get('op_12345678',stranger)).error,'operation_access_denied');
  assert.equal((await service.evaluate('op_12345678',stranger)).error,'operation_access_denied');
});

test('ordinary requester cannot approve a privileged operation',async()=>{
  const {service,items}=fixture(); await service.submit(envelope(),context); await service.evaluate('op_12345678',context);
  const requester={identity:{status:'active',subject:'owner-1',role:'member'}};
  assert.equal((await service.approve('op_12345678',{},requester)).error,'approval_role_required');
  assert.equal(items.get('op_12345678').state,'AWAITING_APPROVAL');
});
