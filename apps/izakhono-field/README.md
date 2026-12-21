# IZAKHONO FIELD

IZAKHONO FIELD is an original IZAKHONO-owned, offline-first field sales PWA for B2B manufacturers, wholesalers and distributors. It is designed for customer coverage, representative visits, order-draft capture and manager territory oversight.

## Included in this branch

- Installable responsive PWA with an application-shell service worker.
- Local customer book, visit planning/outcomes and order drafts.
- IndexedDB event queue for offline-first work.
- Explicit pending, accepted and rejected synchronisation states.
- Same-origin sign-in/sign-out proxy to FORTRESS, session bootstrap and server-side session validation.
- Secure, HttpOnly session and refresh cookies; a separate CSRF cookie for protected browser mutations.
- Tenant-scoped FIELD sync and manager summary endpoints.
- Manager territory creation, assignment, listing and deletion, with locally calculated representative route previews.
- Tenant-scoped product catalogue browsing for signed-in representatives and manager-only product creation.
- Order drafts can select a catalogue SKU and capture its current manager-maintained price and optional stock snapshot; offline/local mode retains manual draft capture.
- Role and entity/platform scope checks; idempotent event acceptance.

## Local development

Serve the PWA over localhost or HTTPS and proxy its same-origin `/api` requests to the FIELD API. The API defaults to `127.0.0.1:8091` and is started with:

    node products/izakhono-field/src/server.mjs

Run API tests with:

    npm --prefix products/izakhono-field test
    npm --prefix products/izakhono-field run check

The PWA itself can be served by a static development server, but its authentication and synchronisation calls require the same-origin API proxy.

## FORTRESS configuration

The API supports these server-side settings:

- `FORTRESS_AUTH_API_URL` — FORTRESS API origin used for login, refresh and logout proxy calls.
- `FORTRESS_IDENTITY_SESSION_URL` — FORTRESS session-introspection endpoint.
- `FIELD_IDENTITY_MAP` — protected mapping of FORTRESS principal and tenant IDs to FIELD entity, platform and role.
- `FIELD_DATA_FILE` — durable JSON event/territory store path.

The identity mapping is server-side configuration, not browser data. Only explicitly mapped principals receive a FIELD role and entity/platform scope. Unknown users, invalid sessions, unmapped tenants and identity-service failures fail closed.

## Operational boundaries

- Code for the FORTRESS adapter exists; a live FORTRESS connection is **not** implied until the real endpoints, response contract and protected identity map are configured and tested in the target environment.
- Offline records remain on the device until an authenticated sync is accepted by the server. A successful local save is not a server confirmation.
- The current server store is an atomic JSON file. Production operation requires an IZAKHONO-owned persistent volume or database, backups, restore testing, monitoring and a tested recovery procedure.
- Order records remain drafts. FIELD does not create ERP sales orders, reserve stock, promise delivery, issue invoices or accept payments.
- Catalogue prices and optional stock values are manager-maintained snapshots, not a live ERP catalogue or stock feed. Order capture records the selected snapshot; it does not reserve inventory.
- Territory route previews use available customer coordinates and straight-line distance. They are not road routes, traffic-aware ETAs or continuous GPS tracking.
- No production deployment is claimed. Production requires an IZAKHONO-owned HTTPS route, same-origin API proxy, live FORTRESS integration tests, persistent storage and operational acceptance.

## Security notes

- Browser session and refresh tokens are held in Secure, HttpOnly, SameSite=Strict cookies and are not exposed to browser JavaScript.
- FORTRESS-authenticated write operations require a same-origin HTTPS Origin and double-submit CSRF proof.
- The legacy SHA-256 bearer-token staff configuration is retained for isolated development/service accounts only when the FORTRESS adapter is not configured.
- Keep the API on a private network behind the IZAKHONO-owned EDGE/TLS layer. Do not expose the Node process directly to the public internet.
- Customer location fields are optional; collect them only for a legitimate business purpose and with appropriate notice.
