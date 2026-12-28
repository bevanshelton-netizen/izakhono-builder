# FORTRESS owned runtime

This service runs the FORTRESS recursive-cycle API inside the IZAKHONO-owned HOST network. It uses the existing PostgreSQL service and does not depend on Vercel, GitHub Actions, or a hosted database at runtime.

## Trust boundary

- The API accepts short-lived Ed25519-signed JWTs only. The issuer and audience are pinned by environment configuration; key IDs are allow-listed in `FORTRESS_JWKS_JSON`.
- Claims must include `sub`, `tenant_id`, `role`, `active: true`, `iat`, and `exp`. Roles are OWNER, SECURITY_ADMIN, ANALYST or VIEWER. Tokens expire within 15 minutes.
- The production identity issuer must own the Ed25519 private key. This service receives public keys only.
- Tenant context is established transaction-locally by the PostgreSQL adapter after request authentication and authorization.
- The database role is separate, non-owner, non-superuser, NOBYPASSRLS and NOINHERIT. It has no UPDATE, DELETE or TRUNCATE permission on the journal.
- Hardening approval intentionally fails closed until the authoritative IZAKHONO change-control verifier is connected. No automated destructive remediation is exposed.

## Build and database activation

Build context is the repository root and the Dockerfile is `products/fortress-security/runtime/Dockerfile`.

Before starting the service:
1. Provision `fortress_runtime` with a unique secret and no role memberships.
2. Apply `migrations/001_fortress_cycle_journal.sql` using the IZAKHONO migration controller as the database migration owner.
3. Set `FORTRESS_DATABASE_URL` to the runtime role connection string.
4. Configure the trusted access-token issuer/audience/JWKS, the separate change-approval issuer/audience/JWKS, and the GUARDIAN event issuer/audience/JWKS. The identity/change-control service must write revocations to `fortress_session_revocations` using its privileged tenant-scoped role and issue one-time approval tokens bound to the requested hardening evidence. Approval claims must include `typ=FORTRESS_CHANGE_APPROVAL`, `action=FORTRESS_HARDEN`, `approved=true`, `approval_id`, `tenant_id`, `layer`, `evidence_reference`, `requester_sub`, `approver_sub`, `approver_role`, `iat` and `exp`. Approval lifetime is limited to ten minutes; the approver must be a different OWNER or SECURITY_ADMIN from the requester. Each approval ID is atomically consumed once.
5. Mount `/api/fortress/cycle` through the owned Caddy edge.
6. Verify `/health`, tenant-isolation tests, signed-session acceptance/rejection, audit-chain verification and recovery before enabling customer traffic.

The container health endpoint remains unavailable until PostgreSQL and the journal migration are present. Do not bypass this readiness gate.

## Routes

- `GET /health` — database and migration readiness only.
- `GET /api/fortress/cycle` — authenticated current cycle.
- `POST /api/fortress/cycle` — authenticated start, advance or reopen action.
- `POST /api/fortress/guardian/events` — signed service-to-service GUARDIAN event intake.

This package is deployment-ready configuration, not evidence that the production container has been started or that a live database has been migrated. No scan is run automatically on startup.
