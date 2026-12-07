# FORTRESS Integration Contract Discovery — 2026-11-28

## Status

**Discovery complete; cross-service authorization integration is not yet safe to implement.** This document records the observed contract in the current `bevanshelton-netizen/SHELTON-FORTRESS` default branch and defines the minimum contract needed before IZAKHONO HOST can rely on FORTRESS for authorization.

This is an integration assessment, not a claim that FORTRESS is already a centralized policy decision point. FORTRESS remains Alpha according to its own README and still has real-world release gates.

## Verified FORTRESS implementation

Repository inspected: `bevanshelton-netizen/SHELTON-FORTRESS`, default branch `main`.

Observed implementation:

- FastAPI application under `apps/api/app/main.py`.
- User access tokens are issued by `create_access_token(user_id, organisation_id, role)` in `apps/api/app/security.py`.
- The token is signed with HS256 using the FORTRESS `JWT_SECRET`.
- Current claims are `sub`, `org`, `role`, `iat`, and `exp`. The implementation does not currently add an issuer, audience, token identifier, or explicit token version.
- `current_user()` decodes the token, loads the user by `sub` from the FORTRESS database, and checks that the user exists and is active. Role enforcement uses the database-backed user role through `require_role()`.
- FORTRESS defines local roles: `viewer`, `auditor`, `technician`, `administrator`, and `owner`.
- FORTRESS has organisation-scoped application queries and an audit log with a keyed integrity chain.
- The partner API uses separately provisioned `ft_live_` API keys. Keys are stored as keyed hashes, associated with one FORTRESS organisation and a restricted scope set. The currently declared partner scopes are `risk:assess` and `domain:assess`.
- The partner endpoints currently provide risk and domain-lookalike assessment. They are not general-purpose HOST authorization endpoints.

Primary files inspected:

- `apps/api/app/security.py`
- `apps/api/app/main.py`
- `apps/api/app/models.py`
- `apps/api/app/schemas.py`
- `apps/api/app/config.py`
- `docs/FORTRESS-SECURITY-ARCHITECTURE.md`
- `README.md`

## What is not yet a verified contract

The inspected implementation does not establish a supported cross-service authorization interface for HOST:

1. No documented or verified token introspection endpoint was found.
2. No documented JWKS/public-key discovery contract was found; current user access tokens use a shared HS256 secret.
3. No verified service-to-service client-credentials exchange or workload identity contract was found for HOST.
4. No general authorization decision endpoint was found that accepts a principal, action, resource and tenant context and returns a signed or otherwise authenticated policy decision.
5. The partner API's two risk-assessment scopes do not authorize HOST customer, domain, site, job, billing, mailbox, DNS or deployment operations.
6. The FORTRESS user JWT includes organisation and role claims, but HOST must not treat caller-supplied claims as tenant authority or independently trust a token signed with a copied/shared application secret.
7. No cross-application tenant mapping between FORTRESS organisations and HOST customers has been verified.

The existing `IZAKHONO_FABRIC_URL` and `IZAKHONO_FABRIC_INTERNAL_TOKEN` settings are not evidence of a FORTRESS authorization contract. They are configured for the FORTRESS application-fabric integration and must not be repurposed without a separately documented contract.

## Required FORTRESS-to-HOST contract

Before enabling protected HOST routes, FORTRESS must publish and test a versioned service contract covering:

### 1. Workload authentication

- A distinct HOST workload identity, provisioned and revocable by FORTRESS.
- Short-lived service credentials or asymmetric signed assertions with explicit issuer, audience, expiry, token identifier and key identifier.
- Key rotation and revocation semantics.
- TLS requirements and replay protection.
- No shared application database, shared signing secret, or human-user password/API key embedded in HOST configuration.

### 2. Verified principal

A successful authentication result must bind, cryptographically and server-side:

- principal identifier and principal type;
- FORTRESS organisation identifier;
- mapped HOST customer/tenant identifier (or an explicit mapping lookup);
- permitted roles/scopes and authentication assurance;
- token/credential identifier and expiry;
- issuer and intended audience.

HOST must derive tenant scope exclusively from this verified principal and a controlled FORTRESS↔HOST tenant mapping. A request body, query parameter, arbitrary header, or unverified JWT claim must never set tenant scope.

### 3. Authorization decision

The versioned decision contract must cover:

- principal;
- action;
- resource type and resource identifier;
- tenant/customer scope;
- relevant context and policy version;
- allow/deny result;
- stable decision identifier;
- reason code suitable for audit without leaking sensitive policy data;
- issued-at and expiry;
- authenticated integrity protection.

Unknown actions, resources, tenants, stale decisions, unavailable FORTRESS, invalid signatures, and ambiguous mappings must deny by default. HOST must define which low-risk reads may use bounded, revocable decision caching; mutations and privileged actions should require a fresh decision unless FORTRESS explicitly defines another safe model.

### 4. Audit and lifecycle

- HOST supplies a correlation/request ID and its own immutable event ID.
- FORTRESS returns a decision ID that HOST records with the action.
- HOST records actor, tenant, action, resource, decision, result and timestamps transactionally with successful mutations.
- Denied attempts are recorded without exposing resource existence across tenants.
- Workload disablement, user disablement, tenant suspension and policy changes have documented propagation/revocation expectations.

## HOST implementation sequence after the contract exists

1. Add a fail-closed FORTRESS client with strict TLS, bounded timeouts, response-size limits and schema validation.
2. Verify FORTRESS-issued service credentials and audience; reject tokens without required issuer, audience, expiry and key identity.
3. Resolve the HOST tenant only from the authenticated FORTRESS principal and approved tenant mapping.
4. Add a single authorization middleware/service for action/resource decisions. Do not scatter ad-hoc role checks across handlers.
5. Pass the verified tenant into every repository transaction; implement PostgreSQL row-level security with a dedicated non-owner, non-superuser runtime role and transaction-local tenant context.
6. Add cross-tenant negative tests for direct IDs, nested resources, list/count/search paths, updates, deletes, idempotency replays and error behavior.
7. Couple successful mutation audit records to the same database transaction and persist the FORTRESS decision reference.
8. Keep all protected HOST routes unavailable if authentication or authorization is not configured or FORTRESS cannot provide a valid decision.

## Current HOST safety posture

Until the above contract is implemented and verified:

- Do not connect HOST directly to FORTRESS's private HS256 signing secret.
- Do not accept a FORTRESS user JWT as HOST authorization merely because it decodes.
- Do not reuse the FORTRESS partner risk-assessment API key for HOST administration or tenant authorization.
- Do not infer a FORTRESS organisation ID equals a HOST customer ID.
- Keep HOST protected routes fail-closed; retain the existing owner-token path only as a temporary restricted development/admin mechanism, not as tenant authorization.
- Keep site acceptance disabled until a separate trusted HTTPS/DNS/content evidence verifier exists.
- No production activation, credential provisioning, database migration, DNS change or deployment is authorized by this discovery.

## Acceptance criteria for closing this integration gate

- FORTRESS publishes a versioned machine-readable contract and matching server implementation.
- HOST has a dedicated revocable workload identity.
- Positive and negative authentication/authorization contract tests pass.
- Tenant mapping is explicit, unique, audited and revocable.
- Cross-tenant isolation tests pass against PostgreSQL with the actual least-privilege runtime role and RLS enabled.
- FORTRESS outage, timeout, invalid credential, stale decision and policy-deny tests all fail closed.
- Mutation audit and decision references are transactionally verified.
- Security review confirms no shared-secret trust shortcut or client-controlled tenant context remains.

**Conclusion:** FORTRESS is a real identity-aware application with local authentication, RBAC, tenant-scoped queries, partner API scopes and audit integrity. The current repository does not yet expose a verified generic authorization service contract for IZAKHONO HOST. Build the contract first; integrate second.
