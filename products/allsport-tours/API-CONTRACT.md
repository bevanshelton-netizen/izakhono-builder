# ALLSPORT TOURS — API Contract (Planned)

**Contract state:** design baseline; no public API is claimed live.

## Public read routes

| Method | Route | Purpose | Exposure |
|---|---|---|---|
| GET | /api/v1/public/sports | Active sports catalogue | Public, cacheable |
| GET | /api/v1/public/events | Verified published event summaries | Public, cacheable |
| GET | /api/v1/public/destinations | Published destination summaries | Public, cacheable |
| GET | /api/v1/public/collections | Five service collections and descriptions | Public, cacheable |
| GET | /api/v1/public/packages/:slug | Published package preview only | Public; never exposes internal supplier costs |

Public event results must exclude unverified event claims. Public package responses must exclude internal notes, supplier identity where contractually confidential, private evidence, customer records, margins and internal release-gate details.

## Public write route

### POST /api/v1/public/enquiries

Accepts a non-binding enquiry only. It does not reserve inventory, create a booking, initiate payment or commit the business to supplier purchases.

Required fields: contact_name, contact_email, privacy_notice_version, consent=true.

Optional fields: contact_phone, sport_id, event_id, destination_id, preferred_start, preferred_end, party_size, collection_preference, budget_currency, budget_amount, message.

Controls:
- validate and normalise all input server-side;
- enforce request-size limits, bot/rate protection and duplicate detection;
- record consent timestamp and notice version;
- return a non-sensitive enquiry reference;
- never echo private contact details into public logs;
- do not accept passport, identity-document or payment details on this route;
- clearly state that an enquiry is not a booking.

## Authenticated operations routes

All routes below require a FORTRESS-authenticated principal, server-side role and record-scope checks, CSRF protection for cookie-authenticated writes, rate limits and audit events.

- /api/v1/ops/suppliers — supplier CRM and evidence review.
- /api/v1/ops/events — event catalogue and verification.
- /api/v1/ops/packages — package versions, components and release gates.
- /api/v1/ops/quotes — costing, quote versions and approval.
- /api/v1/ops/enquiries — enquiry assignment and pipeline.
- /api/v1/ops/bookings — booking fulfilment after valid customer acceptance.
- /api/v1/ops/groups — group membership and contribution ledger.
- /api/v1/ops/incidents — traveller safety and escalation.
- /api/v1/ops/audit — restricted audit review.

## Supplier routes

Supplier users are scoped to their own organisation and assigned quote requests. They cannot view customer identity documents, internal margins, other suppliers' quotations, or internal approval notes.

- /api/v1/supplier/profile
- /api/v1/supplier/evidence
- /api/v1/supplier/rates
- /api/v1/supplier/quote-responses

Self-submitted evidence remains unverified until an authorised reviewer records a decision.


### Supplier operations routes (planned)

Internal routes require FORTRESS authentication, role and supplier-scope checks, CSRF protection for cookie-authenticated writes, idempotency on retryable writes and redacted audit events.

- GET/POST /api/v1/ops/suppliers
- GET/PATCH /api/v1/ops/suppliers/:supplier_id
- GET/POST /api/v1/ops/suppliers/:supplier_id/contacts
- GET/POST /api/v1/ops/suppliers/:supplier_id/evidence
- POST /api/v1/ops/suppliers/:supplier_id/evidence/:evidence_id/review
- GET/POST /api/v1/ops/suppliers/:supplier_id/approvals
- GET/POST /api/v1/ops/suppliers/:supplier_id/rate-cards
- GET/POST /api/v1/ops/suppliers/:supplier_id/availability
- POST /api/v1/ops/supplier-quote-requests
- GET /api/v1/ops/supplier-quote-requests/:request_id/responses
- POST /api/v1/ops/supplier-quote-responses/:response_id/review

OWNER-only operations include supplier appointment approval, scope changes, non-standard commercial commitments and package release. Evidence review is limited to OWNER or SUPPLIER_REVIEWER. The API must not permit a supplier user to approve its own evidence, appointment, rates or quote response.

### Supplier portal scope

Supplier portal principals may access only their own organisation, permitted profile fields, their own evidence submissions and quote requests explicitly assigned to that organisation. They must not access internal notes, approval deliberations, other suppliers' rates, customer document references, internal margins or package release controls.

## Payment routes — disabled until acceptance

- /api/v1/payments/ikhokha/intent
- /api/v1/webhooks/ikhokha

These routes must not be enabled until the merchant account, server-side credentials, signature verification, idempotency, refunds, settlement reconciliation and end-to-end acceptance tests are complete. Provider credentials never reach the browser. The initial provider is iKhokha only. No alternate provider is activated by default.

## Error contract

Use a stable envelope with code, message, request_id and optional field-level details. Never return stack traces, SQL errors, secrets, private supplier terms or document object keys to callers.

## Versioning and compatibility

- All routes are under /api/v1.
- Breaking changes require a new major route version.
- Quote, package and policy snapshots are immutable once issued or accepted.
- Every write operation that can be retried must accept an idempotency key.
- Public responses must include only explicitly approved fields.
