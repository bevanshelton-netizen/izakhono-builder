# IZAKHONO HOST — API security review and release gates

**Review basis:** control-plane route inspection on the current `feat/host-postgres-authority-schema` branch  
**Status:** Findings and required gates; no production changes  
**Purpose:** Prevent owner-only controls from being mistaken for tenant-safe or evidence-verified APIs.

## Executive finding

The current control plane is a restricted owner/admin development surface. Its shared `HOST_RUNTIME_TOKEN` gate is not a substitute for FORTRESS identity, per-action authorization or tenant isolation. Do not expose it to customer accounts or third-party integrations.

The current routes have useful baseline protections (constant-time shared-token comparison, request-size limits, path traversal checks for deployed content, and PostgreSQL transactions in selected operations), but those controls do not establish customer-level authorization.

## Route inventory and current trust model

| Route | Current access | Current behavior | Release classification |
|---|---|---|---|
| `GET /health`, `GET /api/health` | Public | Service/database health only | Public operational endpoint; keep response minimal |
| `GET /api/tls/ask?domain=...` | Public | Reveals whether a requested domain is provisioned | Edge integration endpoint; rate-limit and restrict caller/network at edge where possible; do not treat as customer API |
| `GET /api/sites` | Shared owner token | Returns site inventory | Owner/admin only; not tenant scoped |
| `GET /api/dashboard` | Shared owner token | Platform dashboard | Privileged operator only |
| `GET /api/customers` | Shared owner token | Customer inventory | Privileged operator only |
| `GET /api/domains` | Shared owner token | Domain inventory | Privileged operator only |
| `GET /api/jobs` | Shared owner token | Job inventory | Privileged operator only |
| `POST /api/onboard` | Shared owner token | Creates customer/domain/site/subscription/invoice/jobs/mailbox plans | Privileged operator only; no payment collection or external provisioning implied |
| `PATCH /api/jobs/:id/status` | Shared owner token | Changes a stored job status and writes an audit event | Administrative state change only; not job execution |
| `GET /api/provisioning-plan` | Shared owner token | Returns the configured plan | Owner/admin only |
| `POST /api/sites/provision` | Shared owner token | Creates a site record and starter content | Owner/admin only; caller-supplied customer ID must not be trusted as tenant proof |
| `POST /api/sites/:id/content` | Shared owner token | Writes bounded site files and records deployment metadata | Owner/admin only; requires tenant ownership check before customer exposure |
| `POST /api/sites/:id/accept` | Shared owner token | Marks acceptance from submitted evidence fields | Owner/admin only; submitted evidence IDs and timestamps are assertions, not independently verified evidence |

## Findings requiring closure

### F-01 — Shared owner credential is not tenant authorization
All protected API routes currently rely on one shared owner token. It does not identify the individual actor, provide customer scope, distinguish read from write permissions, or carry a FORTRESS decision. Keep these routes private and owner-only until the FORTRESS principal contract, route policy and scoped repository enforcement are implemented.

### F-02 — Tenant ownership is not enforced at route/repository boundaries
Some site operations accept or resolve resource IDs and customer IDs without deriving tenant scope from a verified principal. A caller-provided `customer_id` is untrusted input. Before customer access, every resource must be resolved through its canonical ownership relationship inside the same scoped transaction, with cross-tenant negative tests.

### F-03 — Acceptance endpoint trusts submitted assertions
The site acceptance route validates evidence field shape and recency, but it does not fetch or cryptographically verify the referenced evidence. A caller with the shared owner token can submit arbitrary evidence IDs and set `verified: true`. This endpoint must not be used as production acceptance proof until evidence is independently retrieved from a trusted verifier, bound to the correct site/domain and check type, and verified for authenticity, freshness and integrity. Keep public-live activation gated.

### F-04 — Public TLS authorization probe is enumerable
The public `/api/tls/ask` route answers whether a supplied domain is provisioned. It exists for edge certificate authorization and is not a customer-facing API. Before public production use, restrict access to the trusted edge path where architecture permits, apply rate limiting and abuse monitoring, and ensure responses disclose no customer identity or metadata. Validate compatibility with the actual edge challenge before changing its access model.

### F-05 — Job status is not job execution
The status PATCH route can set states including `running` and `verified`, but does not execute an allow-listed worker or produce execution evidence. A status value must never be represented as proof that provisioning, DNS, mail, TLS or deployment work actually ran.

### F-06 — Audit actor attribution is incomplete
Current owner-level audit actor labels are placeholders unless tied to an authenticated FORTRESS principal. Mutations must record verified actor, action, resource, customer scope, decision ID, outcome and correlation ID. Mutation audit writes must be atomic; denied requests need a protected audit path.

## Required implementation sequence

1. Confirm the real FORTRESS principal and decision contract with its implementation owner. Do not invent issuer URLs, JWT claims, keys or token formats.
2. Implement a fail-closed authorization adapter and explicit action/resource policy for every protected route.
3. Derive tenant scope exclusively from the verified principal; never accept it from request body, query or arbitrary headers.
4. Add ownership constraints and PostgreSQL RLS, using a dedicated non-owner runtime database role with no `BYPASSRLS`.
5. Convert repository access to scoped transactions and test pooled-connection scope isolation.
6. Add cross-tenant negative tests for list/detail/update, nested IDs, dashboard aggregates, job status, content writes and idempotency replay.
7. Replace assertion-only acceptance with independently verified, site-bound evidence.
8. Implement allow-listed job execution and verifiable artifacts separately from status updates.
9. Integrate actor-attributed, tamper-evident FORTRESS audit evidence.
10. Complete security review and isolated integration tests before requesting a separate production activation decision.

## Immediate containment guidance

- Keep the control-plane manager port private; do not bind it to public ingress.
- Do not issue customer credentials or publish these administrative endpoints as customer APIs.
- Do not mark a site publicly live solely because the current acceptance endpoint returns success.
- Do not use job status values as evidence of execution.
- Do not change `/api/tls/ask` access behavior until the trusted edge caller and certificate challenge flow are confirmed.
- No production database, credentials, DNS, routing, infrastructure or customer data are modified by this review.

## Completion criteria

This review is closed only when each finding has an implementation commit, tests executed with the restricted runtime role, cross-tenant denial evidence, a FORTRESS decision/audit correlation example using non-production credentials, and a documented rollback. Documentation and CI green alone do not satisfy these criteria.

## Remediation update — fail-closed acceptance containment

The site acceptance route has now been changed to return HTTP 503 with `trusted_evidence_verifier_not_configured`. It no longer accepts caller-submitted `verified: true` flags or changes a site's `public_live` state. This is a containment measure, not completion of F-03: a trusted, independently verifiable HTTPS/DNS/content evidence service still needs to be designed and integrated.

The PostgreSQL-backed runtime CI smoke test now submits deliberately forged acceptance assertions and requires the route to reject them with HTTP 503. The workflow change and runtime change are committed on the review branch; CI has not yet returned a run for the latest commit, so this remediation is pending automated verification.
