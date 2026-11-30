import { validateOperationEnvelope } from './operations.mjs';

const validRef = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 200;

/**
 * Policy-gated orchestration boundary. This service intentionally has no
 * executor and never returns the underlying store or its trusted transition().
 * Identity, policy and approval decisions must come from injected trusted adapters.
 */
export function createOperationService({ store, resolveRequester, evaluatePolicy, verifyApproval } = {}) {
  if (!store || typeof store.createDraft !== 'function' || typeof store.get !== 'function' || typeof store.transition !== 'function') throw new Error('TRUSTED_OPERATION_STORE_REQUIRED');
  if (typeof resolveRequester !== 'function') throw new Error('REQUESTER_RESOLVER_REQUIRED');
  if (typeof evaluatePolicy !== 'function') throw new Error('TRUSTED_POLICY_ADAPTER_REQUIRED');
  if (typeof verifyApproval !== 'function') throw new Error('TRUSTED_APPROVAL_ADAPTER_REQUIRED');

  async function requester(context) {
    const identity = await resolveRequester(context);
    if (!identity || identity.status !== 'active' || typeof identity.subject !== 'string' || !identity.subject.trim()) return null;
    return identity;
  }

  const mayManage = (identity, operation) => identity.role === 'owner' || identity.subject === operation.requestedBy;

  return Object.freeze({
    async submit(envelope, context) {
      const identity = await requester(context);
      if (!identity) return { ok:false, error:'authenticated_requester_required' };
      const validation = validateOperationEnvelope(envelope);
      if (!validation.ok) return { ok:false, error:validation.error, fields:validation.fields };
      // The actor is always derived from the trusted resolver, never the client.
      const { requestedBy: _untrustedActor, ...request } = envelope;
      return store.createDraft({ ...request, requestedBy:identity.subject });
    },

    async evaluate(operationId, context) {
      const identity = await requester(context);
      if (!identity) return { ok:false, error:'authenticated_requester_required' };
      const operation = await store.get(operationId);
      if (!operation) return { ok:false, error:'operation_not_found' };
      if (!mayManage(identity, operation)) return { ok:false, error:'operation_access_denied' };
      if (operation.state !== 'DRAFT') return { ok:false, error:'operation_not_in_draft' };
      const checking = await store.transition(operationId, 'POLICY_CHECK');
      if (!checking.ok) return checking;
      let decision;
      try { decision = await evaluatePolicy({ operation:checking.operation, requester:{ subject:identity.subject, role:identity.role ?? null } }); }
      catch { await store.transition(operationId, 'FAILED'); return { ok:false, error:'policy_service_unavailable' }; }
      if (!decision || !['ALLOW','DENY','REQUIRE_APPROVAL'].includes(decision.decision) || !validRef(decision.policyReference)) {
        await store.transition(operationId, 'FAILED');
        return { ok:false, error:'policy_decision_invalid' };
      }
      if (decision.decision === 'DENY') {
        const failed = await store.transition(operationId, 'FAILED', { policyDecision:'DENY', policyReference:decision.policyReference });
        return { ok:false, error:'policy_denied', operation:failed.operation };
      }
      if (decision.decision === 'REQUIRE_APPROVAL' || checking.operation.requiresApproval === true) {
        const waiting = await store.transition(operationId, 'AWAITING_APPROVAL', {
          policyDecision:decision.decision,
          policyReference:decision.policyReference
        });
        return waiting.ok ? { ok:true, awaitingApproval:true, operation:waiting.operation } : waiting;
      }
      return store.transition(operationId, 'READY', { policyDecision:'ALLOW', policyReference:decision.policyReference });
    },

    async approve(operationId, approvalProof, context) {
      const identity = await requester(context);
      if (!identity) return { ok:false, error:'authenticated_requester_required' };
      const operation = await store.get(operationId);
      if (!operation) return { ok:false, error:'operation_not_found' };
      if (!['owner','approver'].includes(identity.role)) return { ok:false, error:'approval_role_required' };
      if (identity.subject === operation.requestedBy) return { ok:false, error:'four_eyes_approval_required' };
      if (operation.state !== 'AWAITING_APPROVAL') return { ok:false, error:'approval_not_pending' };
      let verified;
      try { verified = await verifyApproval({ operation, approvalProof, approver:{ subject:identity.subject, role:identity.role ?? null } }); }
      catch { return { ok:false, error:'approval_service_unavailable' }; }
      if (!verified || verified.valid !== true || verified.operationId !== operationId ||
          verified.approverSubject !== identity.subject || !validRef(verified.approvalReference) ||
          verified.policyDecision !== 'ALLOW' || !validRef(verified.policyReference)) {
        return { ok:false, error:'approval_not_verified' };
      }
      return store.transition(operationId, 'READY', {
        policyDecision:'ALLOW',
        policyReference:verified.policyReference,
        approvalReference:verified.approvalReference,
        approvedBy:identity.subject
      });
    },

    async get(operationId, context) {
      const identity = await requester(context);
      if (!identity) return { ok:false, error:'authenticated_requester_required' };
      const operation = await store.get(operationId);
      if (!operation) return { ok:false, error:'operation_not_found' };
      if (!mayManage(identity, operation)) return { ok:false, error:'operation_access_denied' };
      return { ok:true, operation };
    }
  });
}
