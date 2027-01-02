# ALLSPORT TOURS API — IZAKHONO-owned runtime

This Node 22 API is designed to run behind the IZAKHONO EDGE/Caddy route on IZAKHONO HOST. It uses IZAKHONO PostgreSQL and is designed for the IZAKHONO-owned FORTRESS identity/session boundary. It does not depend on Vercel, external Hercules or Supabase. The current FORTRESS Identity source is Worker/D1-based; it must be ported or deployed on IZAKHONO-owned runtime with MFA and a dedicated ALLSPORT audience before production. ALLSPORT must not depend on a third-party-hosted FORTRESS deployment.

## Implemented routes

- `GET /health` — liveness only.
- `GET /ready` — readiness check for database and required FORTRESS configuration.
- `GET /api/v1/me` — current FORTRESS principal mapped to explicit ALLSPORT application roles.
- `GET /api/v1/ops/overview` — operational counts; requires `dashboard:read`.
- `GET /api/v1/ops/suppliers` — safe supplier directory fields; requires `suppliers:read`.
- `POST /api/v1/ops/suppliers` — creates a PROSPECT only; requires `suppliers:create`, FORTRESS session and CSRF protection for cookie sessions.
- `GET /api/v1/ops/events` — event catalogue including verification state; requires `events:read`.
- `GET /api/v1/ops/packages` — internal package catalogue; requires `packages:read`.
- `GET /api/v1/ops/approvals` — evidence and release-gate review queue.
- `GET /api/v1/supplier/profile|evidence|rates|quote-requests` — restricted to an OWNER-granted supplier principal/contact on an ACTIVE supplier.
- `POST /api/v1/supplier/quote-responses` — scoped supplier response; server calculates line totals and excludes customer personal information.
- `GET /api/v1/customer/profile|enquiries|bookings|consents` — own customer records only.
- `GET /api/v1/customer/bookings/:id/itinerary` — accepted quote lines, not internal supplier component data.
- `GET /api/v1/customer/bookings/:id/readiness` — own traveller names and checklist states; no private document objects.
- `GET /api/v1/customer/groups` and `GET /api/v1/groups/:id/summary|contributions|payment-schedule` — membership and organiser checks; organisers see group totals, members see only their own ledger entries.
- `POST /api/v1/ops/suppliers/:id/transition` — lifecycle change with reason and DB trigger validation.
- `POST /api/v1/ops/suppliers/:id/approvals` — OWNER-only, accepted-evidence-backed scoped approval.
- `GET /api/v1/ops/supplier-portal-access` — OWNER-only directory of supplier access grants.
- `GET/POST /api/v1/ops/suppliers/:id/portal-access` — OWNER-only supplier login grant management.
- `POST /api/v1/ops/supplier-portal-access/:id/revoke` — OWNER-only revocation with reason.
- `POST /api/v1/ops/ticket-rights/:id/review` — reviewer/owner ticket-rights decision.
- `POST /api/v1/ops/packages/:id/gates/:gate_key` — gate-specific reviewer update.
- `POST /api/v1/ops/packages/:id/release` — OWNER-only bookable release subject to all ten DB gates.
- `POST /api/v1/ops/packages/:id/withdraw` — OWNER-only withdrawal and release re-review.

The API does not create FORTRESS identities or grant supplier portal access. Supplier portal access is OWNER-granted only after the supplier is ACTIVE and the principal has the SUPPLIER_USER role. Supplier users cannot verify themselves, appoint themselves, approve ticket rights, accept their own quotes, create bookings or collect payments. Supplier creation is only a prospect record and is audited. Supplier verification and appointment are separate, evidence-backed actions. Package release requires a fresh OWNER action and the database-enforced ten-gate check.

## Required environment

- `PORT` — default 8080.
- `DATABASE_URL` — IZAKHONO PostgreSQL connection string.
- `DATABASE_SSL=true` — enable certificate-verified PostgreSQL TLS where the owned database endpoint requires it.
- `FORTRESS_IDENTITY_URL` — HTTPS URL of the IZAKHONO-owned internal FORTRESS identity/session service, normally `https://fortress.izakhono.internal`.
- `FORTRESS_TENANT_ID` — exact ALLSPORT tenant ID expected from FORTRESS introspection.
- `FORTRESS_AUDIENCE=allsport-tours-api` — exact relying-party audience expected for ALLSPORT.
- `FORTRESS_INTEGRATION_ACCEPTED=true` — set only after FORTRESS identity, tenant, audience and revocation tests pass.
- `FORTRESS_MFA_ENFORCED=true` — set only after MFA is enforced by the trusted FORTRESS service and independently tested.
- `APP_PUBLIC_ORIGIN` — exact browser origin for cookie-session CSRF checks, e.g. the approved ALLSPORT origin.
- `DB_POOL_SIZE` — optional pool size, default 8.
- `RELEASE_VERSION` — optional release identifier.

The browser must authenticate through the same-origin `/auth/*` IZAKHONO EDGE proxy so host-only FORTRESS cookies are set for the ALLSPORT origin. The PWA never caches `/auth/*` or `/api/*`. The identity adapter calls `GET /api/fortress/session` using the user's bearer session token. The internal service must validate token signature, issuer, the dedicated `allsport-tours-api` audience, expiry, revocation/JTI and active principal, then return the signed-session principal. The adapter fails closed unless the audience, MFA and integration-acceptance flags are explicitly configured. It fails closed if FORTRESS is absent, unreachable, returns invalid data or reports a tenant mismatch. It accepts only HTTPS on an `.izakhono.internal` hostname in production.

**Important integration gate:** the current FORTRESS Identity source has a Creator-specific default audience and does not yet enforce MFA. Before enabling ALLSPORT sessions, FORTRESS must be ported to IZAKHONO-owned runtime, enforce MFA, register/issue the dedicated `allsport-tours-api` audience and pass revocation, tenant-isolation and relying-party tests. Do not reuse a Creator-only token audience or trust unsigned identity headers. Do not route this API to a third-party-hosted Worker/D1 deployment as a production dependency.

## Database

The service never runs migrations automatically. Apply migrations 001–004 only through the IZAKHONO migration runner after backup verification and a non-production rehearsal. It expects the schema and explicit `app_principals` / `principal_roles` grants to exist.

No public endpoint can bootstrap the first OWNER, assign roles or alter FORTRESS credentials. Owner mapping and role grants must be provisioned through a trusted FORTRESS/IZAKHONO administrative procedure and audited.

## Security behaviour

- No CORS is enabled; expose the API through the same-origin IZAKHONO edge route.
- Cookie-authenticated mutations require exact Origin and CSRF cookie/header equality.
- Identity is introspected server-to-server on every protected request; unavailable FORTRESS means deny.
- Every protected operation checks explicit ALLSPORT application roles.
- OWNER role requires a FORTRESS OWNER identity.
- SQL uses parameterized statements.
- Request bodies are capped at 64 KiB.
- Errors return stable codes and request IDs, never SQL errors or stack traces.
- Supplier prospect creation and audit write occur in one database transaction.
- Logs contain request IDs and error codes only; no session tokens, personal documents or supplier private terms.

## Local tests

`npm test`

The API is not live until the native FORTRESS audience, owner bootstrap, database migration, same-origin edge routing, TLS, backup/restore and end-to-end acceptance have all been evidenced.
