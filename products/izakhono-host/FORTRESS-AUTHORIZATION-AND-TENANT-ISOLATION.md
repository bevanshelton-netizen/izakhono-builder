# IZAKHONO HOST — FORTRESS authorization and tenant-isolation design

**Status:** Design gate; not an implementation or activation approval  
**Applies to:** Native HOST control plane and PostgreSQL authority  
**Owner:** IZAKHONO / FORTRESS  
**Production status:** Not enabled

## 1. Purpose

IZAKHONO HOST must not expose customer records or mutate customer resources using a single shared owner credential. FORTRESS is the policy authority for identity, authentication, authorization, credential lifecycle and security audit. HOST remains responsible for enforcing the resulting decision at every API and data-access boundary.

This document defines the integration contract before customer-scoped write APIs or external customer access are enabled. It deliberately does not assume an unverified FORTRESS token format, signing algorithm, key-distribution method or network endpoint.

## 2. Current security boundary

The current native runtime uses one configured `HOST_RUNTIME_TOKEN` (plus a compatibility header) for protected API routes. That is an owner-level shared-secret gate. It does **not** identify an individual operator, prove a FORTRESS policy decision, or scope a request to one customer.

Consequently:

- The existing customer, domain, job, dashboard and onboarding APIs are owner/admin surfaces, not tenant-safe customer APIs.
- A customer identifier supplied in a URL, query string, body or arbitrary header is not proof of access to that customer.
- The current `actor='owner'` audit labels are placeholders, not verified human or service identities.
- `PATCH /api/jobs/:id/status` changes stored status and writes an audit row; it is not a worker execution authorization mechanism.
- Do not expose these routes to customers or third-party integrations until the controls below are implemented and tested.
- Do not treat a successful health check or CI run as evidence of tenant isolation.

## 3. FORTRESS-to-HOST principal contract

FORTRESS must authenticate the caller and produce a verifiable authorization decision. HOST must consume a trusted principal from an authenticated integration—not trust caller-supplied identity fields.

The normalized principal passed to HOST should contain:

| Field | Requirement |
|---|---|
| `actor_id` | Stable, non-secret FORTRESS subject identifier |
| `actor_type` | `human`, `service` or `system` |
| `customer_id` | Required for customer-scoped principals; absent only for explicitly privileged platform operators |
| `roles` | FORTRESS-assigned roles, never accepted from request JSON |
| `permissions` | Explicit action permissions, e.g. `host.domain.read`, `host.site.deploy` |
| `tenant_scope` | One customer or an explicitly approved, audited multi-customer scope |
| `issued_at`, `expires_at` | Bounded validity; expired credentials fail closed |
| `credential_id` | Revocable credential/session reference |
| `decision_id` | FORTRESS decision reference for audit correlation |

The transport and cryptographic verification mechanism must be selected with the FORTRESS implementation owner. It may be a signed short-lived assertion or an authenticated policy/introspection exchange, but the implementation must define issuer, audience, key rotation, replay controls, clock tolerance, revocation behavior, outage behavior and error handling before code is enabled.

HOST must reject missing, malformed, expired, wrong-audience, untrusted-issuer, revoked or insufficiently scoped principals. It must not silently fall back to the owner token or filesystem mode.

## 4. Authorization enforcement

Every protected operation must declare an action and resource scope. Authorization must happen before any read or write.

Examples:

- Customer inventory: platform-level permission only; customer principals receive only their own customer profile.
- Domain inventory/detail: `host.domain.read` and a domain whose `customer_id` matches the principal.
- Domain changes: separate create/update/verify permissions; registrar and DNS side effects require additional operation-specific gates.
- Site content/deployment: `host.site.deploy` for the site’s owning customer.
- Jobs: read and status inspection are distinct from execution; job execution requires an allow-listed job type, target ownership, policy approval and evidence capture.
- Billing: invoice reads and payment/refund actions require separate permissions; payment actions must never be inferred from general customer access.
- Platform-wide dashboards, onboarding, credential administration and cross-tenant support are privileged operator functions with explicit FORTRESS policy decisions.

A request must not choose its own tenant scope. HOST derives scope from the verified principal, then verifies resource ownership in the database. For child resources, ownership must be resolved through the canonical parent relationship inside the same transaction as the operation.

## 5. PostgreSQL defense in depth

Application checks are mandatory, but they should not be the only tenant boundary.

Before tenant-facing access is enabled:

1. Introduce a dedicated least-privilege runtime database role; it must not own tables, be superuser, or have `BYPASSRLS`.
2. Add and validate customer ownership relationships for every tenant-owned resource. Resolve nullable/legacy ownership explicitly; do not guess.
3. Enable and force PostgreSQL row-level security on tenant-owned tables.
4. Set the verified customer scope with transaction-local settings (for example, `SET LOCAL`) after beginning each transaction. Never use a persistent pooled-session setting.
5. Ensure every query uses the scoped transaction and that connection reuse cannot leak a previous tenant’s scope.
6. Add negative tests proving customer A cannot read, update, enumerate, infer or mutate customer B’s records, including through nested IDs, joins, counts, error messages and idempotency replay.
7. Test privileged operator access separately and ensure it is explicitly policy-authorized and audited.

RLS policy design must account for connection-pool behavior and table ownership. Tests must run using the actual restricted runtime role, not the migration or database-owner role.

## 6. Audit and evidence

HOST must record the verified FORTRESS actor and decision context for every security-relevant operation. At minimum:

- event ID and UTC timestamp;
- actor ID/type and credential ID;
- FORTRESS decision ID and action/permission;
- customer scope and resource type/ID;
- outcome (allowed/denied) and stable reason code;
- request/correlation ID;
- bounded, redacted change summary and evidence references.

Never log bearer tokens, passwords, private keys, full payment credentials or unnecessary personal data. Audit writes for mutations must be atomic with the business transaction. Denied attempts should be recorded through a protected audit path without leaking whether another tenant’s resource exists.

Audit records must be append-only for the runtime role. Tamper-evidence, retention, export and independent review requirements must be specified by FORTRESS; a normal mutable JSON column is not, by itself, tamper-evident evidence.

## 7. Owner credential transition

The current shared `HOST_RUNTIME_TOKEN` is retained only as a temporary owner/admin compatibility mechanism for controlled development and CI. Before any customer-facing exposure:

- FORTRESS-backed operator authentication must be available and tested;
- customer/service credentials must be scoped, revocable and attributable;
- shared-secret owner access must be disabled or isolated to a private break-glass path;
- break-glass use must be time-bounded, separately authorized, monitored and audited;
- secrets must be delivered through the approved secret manager, never chat, source control or shell history.

No credential is to be created, rotated or activated as part of this design document.

## 8. Required implementation and acceptance sequence

1. Confirm the FORTRESS principal/decision contract, issuer and verification mechanism with the FORTRESS implementation owner.
2. Add a fail-closed authorization adapter and unit tests for invalid, expired, revoked, wrong-audience and insufficient-permission principals.
3. Add explicit action/resource policies to every protected route; remove identity and tenant decisions from request-controlled fields.
4. Add ownership constraints and RLS migration; validate with a non-owner runtime role.
5. Convert repository methods to accept verified scope and use scoped transactions.
6. Add cross-tenant negative tests for list, detail, mutation, nested resources, dashboard, jobs and idempotency.
7. Add actor-attributed, transactionally coupled audit evidence and tamper-evidence controls.
8. Run isolated integration tests and security review; update the runbook with exact evidence.
9. Only then seek separate owner approval for any deployment or customer-facing activation.

## 9. Explicit non-goals and safety

This design does not:

- claim that FORTRESS is already integrated;
- define or invent a FORTRESS production endpoint, JWT secret, signing key or credential;
- grant customer access or create credentials;
- enable RLS or alter a live database;
- change DNS, routing, hosting, production secrets or infrastructure;
- authorize merging, deployment, migration or spending.

Until the implementation and acceptance sequence is complete, the native HOST control plane remains a restricted development/admin surface.