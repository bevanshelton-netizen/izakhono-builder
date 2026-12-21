# IZAKHONO FIELD API contract

## Authentication and tenant scope

Production can use the IZAKHONO FORTRESS identity authority through the live session introspection endpoint. Configure `FORTRESS_IDENTITY_SESSION_URL` to the FORTRESS API `/api/v1/auth/session` endpoint and `FIELD_IDENTITY_MAP` as a protected JSON array mapping `principal_id`, `tenant_id`, `entity_id`, `platform_id`, and FIELD `role`. FIELD sends only the HttpOnly `__Host-izakhono_session` cookie to FORTRESS for live session validation; it does not read or persist access tokens in browser storage. Unknown principals, tenant mismatches, unavailable identity service and unmapped roles fail closed. FORTRESS roles must be explicitly mapped to FIELD permissions; they are not implicitly interchangeable.

For FORTRESS-cookie writes, the browser must send the readable `__Host-izakhono_csrf` cookie value in `X-CSRF-Token` and a same-origin HTTPS Origin. The legacy hashed bearer-token staff configuration remains available for isolated development and service accounts when the FORTRESS adapter is not configured.

When the FORTRESS adapter is configured, browser requests use the HttpOnly session cookie and FIELD resolves the entity/platform scope from the protected identity map; the client cannot choose another tenant. The bearer-token staff configuration is a development/service-account fallback only when the FORTRESS adapter is not configured. Every sync request must include X-Entity-ID and X-Platform-ID, which are checked against the authenticated scope.

Example staff configuration:

    [
      {
        "id": "rep-001",
        "role": "field_rep",
        "token_sha256": "<sha256 digest>",
        "scopes": [{ "entity_id": "izakhono-africa", "platform_id": "izakhono-field" }]
      }
    ]

## Endpoints

- GET /health — process health only; does not claim database or dependency readiness.
- POST /api/field/sync — accepts up to 100 offline events per request.\n- GET /api/field/summary — manager/admin/owner-only, tenant-scoped aggregate reporting; returns counts and order-draft value without exposing customer payloads.

The sync endpoint returns accepted event IDs, duplicates and rejected events. The summary endpoint aggregates accepted event metadata for the authenticated entity/platform only; field representatives cannot access manager reporting. Idempotency is scoped to the legal entity and platform. In development, accepted events can use the local atomic JSON store. Production shared deployments must set `FIELD_STORAGE_DRIVER=postgres` and use the IZAKHONO PostgreSQL-backed adapter described below; do not use the JSON store across multiple service instances.

Supported event types: customer.created, visit.planned, visit.completed, order.draft.

An order.draft remains a draft. This API does not create an ERP sales order, reserve stock, promise delivery, issue an invoice, or accept payment. Those actions require separate authorised adapters and server-side validation.

## Run

For isolated local development, set FIELD_STAFF_JSON and FIELD_DATA_FILE, then run:

    node products/izakhono-field/src/server.mjs

Default bind is 127.0.0.1:8091. Put the service behind the IZAKHONO-owned private network and FORTRESS/EDGE TLS route; do not expose the process directly to the public internet.

## Shared territory administration

- GET /api/field/territories — manager/admin/owner only; returns territories scoped to the authenticated entity and platform.
- POST /api/field/territories — manager/admin/owner only; creates a territory with a unique name, representative ID, validated polygon and optional route starting coordinate.
- DELETE /api/field/territories/{territory_id} — manager/admin/owner only; removes only a territory in the caller's entity/platform scope.

FORTRESS-authenticated mutations require the same-origin HTTPS Origin and double-submit CSRF token. Territory data is persisted in the FIELD data store with entity/platform ownership, creator and creation timestamp. It is not stored in browser localStorage. Representative route previews in the PWA use locally cached customer coordinates and visit assignments; straight-line distance is an estimate, not road routing or live traffic.

## FORTRESS browser authentication adapter

Configure:
- `FORTRESS_AUTH_API_URL` — FORTRESS API origin used by the server-side login/logout proxy.
- `FORTRESS_IDENTITY_SESSION_URL` — FORTRESS `/api/v1/auth/session` endpoint used for server-side session validation.
- `FIELD_IDENTITY_MAP` — protected mapping of FORTRESS principal and tenant IDs to FIELD entity, platform and role.

The PWA posts credentials only to same-origin `/api/fortress/login`. FIELD forwards them server-to-server to FORTRESS and stores the returned short-lived access token and rotating refresh token in Secure, HttpOnly, SameSite=Strict host cookies. A separate readable CSRF cookie is used only for double-submit protection. Tokens are never returned to browser JavaScript or placed in local storage. The browser may include an MFA code when the FORTRESS account requires it. FIELD refreshes expired access sessions server-to-server using the rotating refresh cookie, replaces both HttpOnly cookies, and preserves the CSRF token. If FORTRESS rejects the refresh token, FIELD clears the browser session.

Sign-out calls same-origin `/api/fortress/logout`, asks FORTRESS to revoke the refresh token, and clears all session cookies. The endpoint reports whether upstream revocation was confirmed. FORTRESS session introspection must be deployed before this adapter can authenticate users. The FIELD app does not claim a live connection merely because the adapter code exists.


## Product catalogue and price snapshots

- GET /api/field/products — manager/admin/owner and field representatives; returns active products for the authenticated entity/platform only.
- POST /api/field/products — manager/admin/owner only; creates a product with SKU, name, ISO currency, integer price in minor units and optional stock quantity snapshot.

SKUs are unique within an entity/platform. Price values are stored in minor currency units (for example, R125.00 is `12500` ZAR cents). Product writes from FORTRESS sessions require same-origin HTTPS and CSRF validation. Field representatives have read-only catalogue access.

This first catalogue is manager-maintained reference data. Stock quantities are snapshots, not reservations or live warehouse inventory. No ERP, accounting or e-commerce connector is active by virtue of these endpoints. Product updates, stock movements, purchase orders and ERP synchronisation are separate future capabilities and must be permissioned and tested before use.

## Durable multi-instance PostgreSQL storage

The migration `db/migrations/0001_field_tenant_store.sql` creates `field_events`, `field_territories`, and `field_products` in the existing IZAKHONO PostgreSQL project. Every row is scoped by the FORTRESS tenant ID, legal entity ID, and platform ID. Database uniqueness constraints enforce event idempotency and prevent duplicate product SKUs or territory names inside that scope.

Production configuration:
- `FIELD_STORAGE_DRIVER=postgres` — explicitly selects shared database storage; the process fails at startup if the database URL or service-role key is missing.
- `SUPABASE_URL` — IZAKHONO PostgreSQL project's HTTPS API origin.
- `SUPABASE_SERVICE_ROLE_KEY` — server-only secret. Never expose it to the PWA, public HTML, logs, or browser environment.

The adapter uses PostgREST from the FIELD server and never connects the browser directly to the database. The three FIELD tables have RLS enabled and forced, no browser-facing policies, and grants revoked from `public`, `anon`, and `authenticated`; only the server's service-role credential can access them. The application also applies tenant/entity/platform filters on every read, write, and delete. FORTRESS must supply a stable tenant ID in the authenticated principal mapping. If tenant scope is missing, durable storage rejects the request.

The database migration is applied to the IZAKHONO project. The repository migration is the reproducible schema source. Runtime credentials and the FORTRESS-to-FIELD identity map must be provisioned in the private service environment before switching production to PostgreSQL. The JSON file adapter remains for isolated tests/development only and is not suitable for replicated production.
