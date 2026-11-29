const ACTIONS = new Set([
  'inventory.read',
  'host.preflight',
  'host.facts',
  'service.health',
  'service.status',
  'resource.summary',
  'release.current',
  'release.stage',
  'release.activate',
  'service.restart',
  'backup.create',
  'backup.verify'
]);
const READ_ONLY = new Set([
  'inventory.read','host.preflight','host.facts','service.health',
  'service.status','resource.summary','release.current'
]);
const ENVIRONMENTS = new Set(['development','test','staging','production']);
const STATES = new Set([
  'DRAFT','POLICY_CHECK','AWAITING_APPROVAL','READY','RUNNING',
  'VERIFYING','SUCCEEDED','FAILED','ROLLED_BACK'
]);
const TRANSITIONS = {
  DRAFT: new Set(['POLICY_CHECK']),
  POLICY_CHECK: new Set(['AWAITING_APPROVAL','READY','FAILED']),
  AWAITING_APPROVAL: new Set(['READY','FAILED']),
  READY: new Set(['RUNNING','FAILED']),
  RUNNING: new Set(['VERIFYING','FAILED']),
  VERIFYING: new Set(['SUCCEEDED','FAILED','ROLLED_BACK']),
  SUCCEEDED: new Set(),
  FAILED: new Set(),
  ROLLED_BACK: new Set()
};
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const boundedString = (value, max=160) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

/**
 * Validate an operation envelope. This is a contract validator, not an executor
 * or durable queue. It deliberately rejects free-form commands and unknown keys.
 */
export function validateOperationEnvelope(input) {
  if (!isRecord(input)) return { ok:false, error:'operation_must_be_object' };
  const allowed = new Set([
    'operationId','idempotencyKey','action','environment','productId',
    'logicalNodeId','executionHostId','parameters','requestedBy',
    'approvalReference','policyDecision','createdAt','expiresAt'
  ]);
  const unknown = Object.keys(input).filter(key => !allowed.has(key));
  if (unknown.length) return { ok:false, error:'unknown_fields', fields:unknown };
  for (const key of ['operationId','idempotencyKey','action','environment','productId','requestedBy']) {
    if (!boundedString(input[key], key === 'idempotencyKey' ? 200 : 160)) {
      return { ok:false, error:`invalid_${key}` };
    }
  }
  if (!/^op_[a-zA-Z0-9_-]{8,80}$/.test(input.operationId)) return { ok:false, error:'invalid_operationId' };
  if (!ACTIONS.has(input.action)) return { ok:false, error:'action_not_allowlisted' };
  if (!ENVIRONMENTS.has(input.environment)) return { ok:false, error:'invalid_environment' };
  if (input.logicalNodeId !== undefined && !boundedString(input.logicalNodeId,100)) return { ok:false, error:'invalid_logicalNodeId' };
  if (input.executionHostId !== undefined && !boundedString(input.executionHostId,160)) return { ok:false, error:'invalid_executionHostId' };
  if (!isRecord(input.parameters)) return { ok:false, error:'parameters_must_be_object' };
  if (JSON.stringify(input.parameters).length > 8192) return { ok:false, error:'parameters_too_large' };
  if (input.approvalReference !== undefined && !boundedString(input.approvalReference,200)) return { ok:false, error:'invalid_approvalReference' };
  if (input.policyDecision !== undefined && !['ALLOW','DENY','REQUIRE_APPROVAL'].includes(input.policyDecision)) return { ok:false, error:'invalid_policyDecision' };
  for (const key of ['createdAt','expiresAt']) {
    if (!Number.isFinite(Date.parse(input[key]))) return { ok:false, error:`invalid_${key}` };
  }
  if (Date.parse(input.expiresAt) <= Date.parse(input.createdAt)) return { ok:false, error:'expiry_must_follow_creation' };
  const mutating = !READ_ONLY.has(input.action);
  if (mutating && input.policyDecision === 'ALLOW') {
    return { ok:false, error:'mutation_cannot_be_preapproved_by_envelope' };
  }
  if (input.policyDecision === 'DENY' && input.approvalReference) return { ok:false, error:'denied_operation_cannot_carry_approval' };
  return { ok:true, mutating, requiresApproval:mutating || input.environment === 'production' };
}

export function canTransitionOperation(operation, nextState) {
  if (!isRecord(operation) || !STATES.has(operation.state) || !STATES.has(nextState)) return false;
  if (!TRANSITIONS[operation.state].has(nextState)) return false;
  if (nextState === 'RUNNING') {
    if (operation.policyDecision !== 'ALLOW') return false;
    if (operation.mutating === true && !boundedString(operation.approvalReference,200)) return false;
  }
  return true;
}

export const operationContract = Object.freeze({
  schemaVersion:'1.0',
  actions:Object.freeze([...ACTIONS]),
  readOnlyActions:Object.freeze([...READ_ONLY]),
  states:Object.freeze([...STATES])
});
