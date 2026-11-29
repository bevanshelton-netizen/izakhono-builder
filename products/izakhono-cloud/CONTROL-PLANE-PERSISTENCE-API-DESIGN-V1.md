# IZAKHONO CLOUD — Persistence and API Boundary Design V1

## Decision

Use the PostgreSQL service already declared in `products/izakhono-super-cloud/docker-compose.yml` as the intended authoritative persistence layer for the SUPER CLOUD control plane, subject to deployment/runtime verification. Extend the existing `products/izakhono-super-cloud/control-plane/schema.sql` model through versioned migrations. Do not introduce a second D1 or JSON-file cloud database.

This is a design specification, not an executable migration. No database was created or changed.

## Verified repository facts

- SUPER CLOUD Compose declares a PostgreSQL 17 service with a persistent named volume.
- The current control-plane Node server does not connect to PostgreSQL. It persists its records in `super-cloud-state.json`.
- The existing SQL schema defines tenants, projects, environments, regions, workloads, deployments, domains and events.
- The SUPER CLOUD API server currently authenticates protected routes using one global bearer token.
- FORTRESS Identity has a D1-backed principal/session store and a token introspection endpoint. It is the intended upstream identity authority, not the cloud tenant/project membership database.
- HOST has a separate D1 schema for managed-hosting customers, domains, sites, subscriptions, invoices and jobs. Do not repurpose that database as the general cloud control plane.

## Persistence ownership

| Domain | Authoritative owner |
|---|---|
| Principal authentication, access sessions, refresh/revocation | FORTRESS Identity |
| Cloud tenant, project and membership | SUPER CLOUD PostgreSQL |
| Cloud resource and provider binding | SUPER CLOUD PostgreSQL |
| Jobs, idempotency and execution attempts | SUPER CLOUD PostgreSQL |
| Policy, approvals, quotas and price-estimate references | SUPER CLOUD PostgreSQL |
| Append-only cloud audit events | SUPER CLOUD PostgreSQL, with export/retention controls |
| Managed website customer subscriptions/invoices | IZAKHONO HOST commercial domain, linked by stable references |
| Physical provider inventory | Provider adapter observations, reconciled into cloud inventory |

## Proposed additive schema groups

Create a migration only after reviewing the live deployment's migration runner, backup and rollback conventions.

1. `cloud_memberships`
   - subject ID from FORTRESS, tenant FK, role, status, created/revoked timestamps.
   - project membership represented through a normalized `cloud_membership_projects` join table.
   - unique active membership constraints and tenant/project composite indexes.
2. `cloud_jobs`
   - tenant/project, actor subject, operation enum, typed payload reference, state, idempotency key, request fingerprint, correlation ID, attempt/max attempts, timestamps and structured error.
   - unique key on (tenant_id, project_id, operation, idempotency_key).
   - no shell command, arbitrary executable or free-form provider command column.
3. `cloud_job_attempts`
   - append-only attempt number, start/end, worker identity, outcome, bounded error and evidence references.
4. `cloud_policy_decisions`
   - actor, scope, action, policy version, allow/deny/approval-required, reason codes, cost estimate reference, approval reference and timestamp.
5. `cloud_approvals`
   - scope, requester, required role, state, expiry, decision actor/time and immutable decision evidence.
6. `cloud_quotas` and `cloud_quota_reservations`
   - tenant/project/resource kind, hard limit, observed usage, reserved amount, source timestamp and version.
   - reservations are transactional and idempotent; never trust stale usage as available capacity.
7. `cloud_cost_estimates`
   - currency, amount in minor units, billing period, catalogue version, provider/region, calculated time and expiry.
   - an estimate is not a payment, invoice or authorization to spend.
8. `cloud_audit_events`
   - event ID, occurred-at, actor, tenant/project, action, target, outcome, correlation ID, evidence references and structured metadata.
   - deny UPDATE/DELETE to the application role; retention/export and privileged break-glass procedures must be separately governed.
9. `cloud_provider_bindings` and `cloud_inventory_observations`
   - adapter/provider resource identifiers, region, observed time, ownership classification and reconciliation state.
   - external provider IDs alone never prove tenant ownership.

## API trust boundary

Every protected API request must follow this order:

1. Enforce TLS at the trusted ingress and reject malformed/oversized requests.
2. Extract bearer token; do not accept identity, role, tenant or project authority from request JSON.
3. Call a FORTRESS verifier adapter. Verify trusted issuer, exact audience, signature/introspection response, expiry, not-before, active principal and revocation/session state.
4. Resolve subject membership from PostgreSQL and verify requested tenant/project relationship.
5. Authorize the exact action using the least-privilege role matrix.
6. Evaluate policy, quota freshness, price estimate validity and approval requirements.
7. In one database transaction, write the job/idempotency claim and audit decision; reserve quota if applicable.
8. Return a job reference. A separate worker claims the job with a lease and performs only typed, allow-listed operations.
9. Record provider observation and job attempt; reconcile actual state. Never infer success from request acceptance.
10. Emit immutable audit evidence for success, failure, denial, approval and rollback.

## Required database invariants

- Foreign keys and composite constraints prevent a project from being used with a different tenant.
- Every tenant-owned lookup includes tenant scope, not only a globally unique resource ID.
- Every job, approval, quota reservation, provider binding and audit event has tenant/project scope where applicable.
- Idempotency claim and job creation are atomic.
- A job lease prevents concurrent workers from executing the same attempt.
- Terminal jobs cannot transition back to running; retries create a new bounded attempt with explicit policy.
- Approval cannot be supplied by the requester when separation of duties requires a second person.
- Audit rows are append-only for normal application roles.
- Provider mutation remains disabled until the specific adapter, credential boundary, price/cost control, approval and rollback are independently reviewed.

## Required tests before migration or route exposure

- Cross-tenant and cross-project ID substitution returns no data and causes no side effects.
- Missing, expired, future-dated, revoked, wrong-issuer and wrong-audience identity fails closed.
- FORTRESS timeout/unavailability fails closed.
- Idempotency same-key/same-request replays the same job; same-key/different-request conflicts.
- Concurrent duplicate requests create one job and one quota reservation.
- Stale quota and expired price estimate block work.
- Approval-required operations cannot execute while pending/rejected/expired.
- Audit records include actor, scope, decision, target and correlation ID.
- Database transaction rollback leaves no partial job/reservation/audit state.
- Backup restore and migration rollback are tested against a disposable environment.

## Rollout gates

1. Confirm actual SUPER CLOUD host, deployment path, Postgres connectivity and secret-management mechanism.
2. Confirm whether the current JSON file contains any real customer records. If so, design a reviewed export/validation/import plan; never silently discard it.
3. Add migration and adapter tests against disposable PostgreSQL only.
4. Implement FORTRESS verifier client with test keys/fixtures.
5. Implement tenant-scoped read-only API routes first.
6. Add job creation and audit writes, still with provider mutations disabled.
7. Run security, concurrency, restore and rollback tests.
8. Obtain explicit approval before applying any migration to a live database or enabling provider-side mutations.

## Non-goals

This design does not create a database, connect to a database, add credentials, apply migrations, expose an API, create a worker, or authorize spending. It is the reviewed boundary for a later implementation.
