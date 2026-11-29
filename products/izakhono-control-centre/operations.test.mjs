import assert from 'node:assert/strict';
import { canTransitionOperation, validateOperationEnvelope } from './operations.mjs';

const now = new Date().toISOString();
const later = new Date(Date.now()+60_000).toISOString();
const base = {
  operationId:'op_12345678abcd',
  idempotencyKey:'idem-001',
  action:'host.preflight',
  environment:'test',
  productId:'izakhono-host',
  logicalNodeId:'NODE01',
  requestedBy:'owner-session',
  parameters:{include:'safe-host-facts'},
  createdAt:now,
  expiresAt:later
};
assert.deepEqual(validateOperationEnvelope(base), {ok:true,mutating:false,requiresApproval:false});
assert.equal(validateOperationEnvelope({...base, action:'shell.exec', command:'id'}).error,'unknown_fields');
assert.equal(validateOperationEnvelope({...base, action:'shell.exec'}).error,'action_not_allowlisted');
assert.equal(validateOperationEnvelope({...base, action:'release.activate', policyDecision:'ALLOW'}).error,'unknown_fields');
assert.equal(validateOperationEnvelope({...base, environment:'production'}).requiresApproval,true);
assert.equal(validateOperationEnvelope({...base, expiresAt:now}).error,'expiry_must_follow_creation');
assert.equal(canTransitionOperation({state:'DRAFT'},'RUNNING'),false);
assert.equal(canTransitionOperation({state:'READY',policyDecision:'ALLOW',mutating:false},'RUNNING'),true);
assert.equal(canTransitionOperation({state:'AWAITING_APPROVAL',policyDecision:'ALLOW',mutating:true},'READY'),false);
assert.equal(canTransitionOperation({state:'READY',policyDecision:'ALLOW',mutating:true},'RUNNING'),false);
assert.equal(canTransitionOperation({state:'READY',policyDecision:'ALLOW',mutating:true,approvalReference:'approval-123'},'RUNNING'),true);
assert.equal(canTransitionOperation({state:'SUCCEEDED'},'RUNNING'),false);
console.log('IZAKHONO Control Centre operation contract tests: PASS');
