# WORKNOW Candidate and Employer Tenant Isolation

## Decision

WORKNOW uses two distinct authorization paths:

- **Candidate identity:** an active IZAKHONO customer session establishes the candidate subject. Candidate operations on an application are authorized by matching that subject to `applicant_subject_id`.
- **Employer authority:** an active WORKNOW membership in the employer's tenant, plus an employer-specific membership and role, authorizes employer operations.
- **Vacancy discovery:** published vacancies are discoverable across employer tenants through a narrowly projected public query. The public response never includes tenant IDs or internal employer data.

A candidate must not be forced to join an employer's tenant to apply for a vacancy. An employer must never be able to read or acknowledge applications outside its own tenant and employer membership.

## Persistence model

The application row retains the employer's `tenant_id` as its security boundary and stores the candidate's stable authenticated subject separately in `applicant_subject_id`. This supports:

- employer lookup: `tenant_id = ? AND employer_id = ? AND id = ?`, followed by active employer membership and permitted role verification;
- candidate lookup: `applicant_subject_id = ? AND id = ?`, with no client-provided tenant selector;
- candidate submission: resolve the published vacancy first, derive its tenant and employer from the database, then persist the authenticated candidate subject;
- candidate withdrawal: conditional update by application ID, applicant subject and allowed current status.

The existing unique constraint `(tenant_id, vacancy_id, applicant_subject_id)` prevents duplicate applications to the same vacancy within the employer tenant.

## Required D1 transaction pattern

State mutation and its success audit record must be issued in one D1 `batch()` call. The audit insert must be conditional on the mutation having succeeded, using a mutation result/CTE pattern supported by the deployed D1 SQLite runtime or an equivalent transaction-safe design. A sequence of independent `run()` calls is not atomic and must not be described as such.

Denied access attempts may be recorded separately as denied audit events, but audit failure must not turn a denied request into an authorized one.

## Required tests

1. Candidate A can read and withdraw their own application even without membership in the employer tenant.
2. Candidate B cannot read or withdraw Candidate A's application.
3. Employer user in tenant A cannot read or acknowledge tenant B's application.
4. Employer user with viewer role cannot acknowledge an application.
5. Candidate submission derives employer tenant from the vacancy record, never from request JSON.
6. A failed or replayed mutation cannot create a success audit event without the corresponding state transition.
7. Public discovery returns published fields only and does not reveal tenant IDs.

## Release status

This ADR corrects the API contract and records the security model. It does not claim the D1 store or HTTP routes are implemented. Those remain release gates; no remote migration or production deployment is authorized by this change.
