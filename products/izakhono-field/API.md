# IZAKHONO FIELD API contract

## Authentication and tenant scope

The sync endpoint requires a bearer token whose SHA-256 digest is stored in FIELD_STAFF_JSON. Every request must include X-Entity-ID and X-Platform-ID. The authenticated staff row must explicitly include both values in its scopes. Production must use TLS at the owned edge and a protected staff configuration; plaintext bearer tokens are not accepted in the staff file.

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

The sync endpoint returns accepted event IDs, duplicates and rejected events. The summary endpoint aggregates accepted event metadata for the authenticated entity/platform only; field representatives cannot access manager reporting. Idempotency is scoped to the legal entity and platform. Accepted events are durably written to an atomic JSON store with entity/platform/actor metadata.

Supported event types: customer.created, visit.planned, visit.completed, order.draft.

An order.draft remains a draft. This API does not create an ERP sales order, reserve stock, promise delivery, issue an invoice, or accept payment. Those actions require separate authorised adapters and server-side validation.

## Run

Set FIELD_STAFF_JSON and FIELD_DATA_FILE, then run:

    node products/izakhono-field/src/server.mjs

Default bind is 127.0.0.1:8091. Put the service behind the IZAKHONO-owned private network and FORTRESS/EDGE TLS route; do not expose the process directly to the public internet.
