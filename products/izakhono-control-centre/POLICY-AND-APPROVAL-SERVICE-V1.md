# Control Centre policy and approval service contract v1

**Status: boundary implemented; trusted provider not connected.** This document specifies the server-side adapters required before policy evaluation or approval can be treated as production authority. The current operation service has no executor and must remain that way until the owner identity, policy, approval, and execution boundaries are independently verified.

## Trust separation

The following are separate authorities and must not be collapsed into a single client-controlled API:

1. **Requester identity resolver** — validates an active owner-portal session and returns a stable subject and server-mapped role.
2. **Policy decision service** — evaluates the immutable operation request against environment, target, action risk, requester authority, current safeguards and policy version.
3. **Approval service** — records a distinct authorized approver's explicit decision against the exact operation and policy context.
4. **Execution authorizer** — later verifies that the operation is READY, unexpired, approved where required, and bound to an enrolled execution host. This adapter is not implemented.

No adapter may accept a browser-supplied role, policy decision, approval reference, approver subject, or execution-host identity as proof.

## Policy adapter

The operation service calls:

```js
evaluatePolicy({ operation, requester: { subject, role } })
```

The trusted service must return one of:

```js
{ decision: 'ALLOW' | 'DENY' | 'REQUIRE_APPROVAL', policyReference: 'immutable-policy-decision-id' }
```

Requirements:

- Bind the decision to the operation ID, idempotency key, request fingerprint, requester subject, environment, target, action, and policy version.
- Return a unique immutable decision reference. Missing or malformed references fail closed.
- Treat unknown actions, unknown targets, stale inventory, missing evidence, unavailable policy dependencies, and policy timeouts as deny/unavailable — never as ALLOW.
- Production and mutating actions require approval even if a policy rule otherwise returns ALLOW.
- Keep policy authoring and policy deployment outside the operation API. Requesters cannot submit or edit policy rules.
- Record decision time, policy version, decision reason code and relevant evidence identifiers without exposing secrets.

## Approval adapter

The operation service calls:

```js
verifyApproval({ operation, approvalProof, approver: { subject, role } })
```

A successful verification must return:

```js
{
  valid: true,
  operationId: 'exact-operation-id',
  approverSubject: 'verified-approver-subject',
  policyDecision: 'ALLOW',
  policyReference: 'immutable-policy-decision-id',
  approvalReference: 'immutable-approval-record-id'
}
```

Requirements:

- Enforce four-eyes approval: the approver subject must differ from the requester subject.
- Verify the approver's role from the authoritative identity source at approval time.
- Bind approval to the exact operation ID, request fingerprint, target, environment, action, policy decision/reference, and expiry.
- Require a fresh, explicit approval action. A login session, generic consent, chat message, or stale approval must not count.
- Enforce expiry, revocation, one-time consumption and replay protection in the authoritative approval store.
- Preserve the approver subject and immutable approval reference in the operation audit trail.
- For production, destructive, payment, DNS, secret-rotation and data-restore actions, apply any additional dual-control or business approval rules defined by the policy.
- Do not permit the requester to approve their own operation, including when they also hold the owner role.

## Persistence and audit

The operation store records policy decision reference, approval reference and approver subject in its append-only transition event. Production deployment must use storage with authenticated access, encryption at rest, backups, retention controls and concurrency guarantees appropriate to the deployment. The current file-backed store is a local durable primitive, not a production multi-instance job database.

## Failure and retry rules

- Missing adapter, timeout, invalid response, unavailable backing store, stale operation, expired request or conflicting idempotency key must not release an operation to READY.
- A failed policy evaluation is terminal for that attempt; a new attempt requires a new operation ID and idempotency key after the underlying issue is resolved.
- An approval proof must be operation-bound and single-use. Replaying it must not approve another operation or re-open a terminal operation.
- Approval state must not be inferred from the presence of an approval reference alone; the authoritative adapter must verify the record.
- All state transitions must be serialized and auditable. No public route may expose the store's trusted transition method.

## Current implementation boundary

Implemented in the Control Centre branch:

- Injected requester, policy and approval adapters.
- Policy decision reference required before progression.
- Distinct approver required; self-approval is rejected.
- Approval proof bound to operation ID and approver subject.
- Policy reference, approval reference and approver subject persisted in operation state/event history.
- No executor, public transition method, provider integration or production activation.

Not yet implemented or verified:

- Real owner identity/session provider.
- Authoritative policy rules service and policy administration.
- Durable approval ledger with expiry/revocation/replay protection.
- Production-grade shared job database and concurrency control.
- Enrolled execution host, node agent, executor and independent target verification.
