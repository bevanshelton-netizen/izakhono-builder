# ALLSPORT TOURS — API Contract (Planned)

**Contract state:** design baseline; no public API is claimed live.

## Implemented source API foundation (not deployed)

The current Node 22 source implements the following protected operational routes:

- GET /health — liveness only.
- GET /ready — database/schema and FORTRESS configuration readiness.
- GET /api/v1/me — current verified FORTRESS principal and ALLSPORT application roles.
- GET /api/v1/ops/overview — aggregate operational counts.
- GET /api/v1/ops/suppliers — safe supplier directory fields with bounded search/pagination.
- POST /api/v1/ops/suppliers — creates a PROSPECT record only; cannot verify or appoint a supplier.
- GET /api/v1/ops/events — internal event catalogue including verification state.
- GET /api/v1/ops/packages — internal package catalogue and release state.
- GET /api/v1/ops/approvals — pending supplier evidence, supplier scope, ticket-rights and package-gate review queue.
- POST /api/v1/ops/suppliers/:supplier_id/transition — controlled supplier lifecycle transition with a recorded reason.
- POST /api/v1/ops/suppliers/:supplier_id/approvals — OWNER-only, evidence-backed service/territory approval.
- GET/POST /api/v1/ops/suppliers/:supplier_id/portal-access — OWNER-only access listing and grant for an existing FORTRESS-linked ALLSPORT app principal with SUPPLIER_USER role and matching supplier contact email.
- POST /api/v1/ops/supplier-portal-access/:access_id/revoke — OWNER-only revocation with reason.
- POST /api/v1/ops/ticket-rights/:right_id/review — authorised ticket-rights evidence decision.
- POST /api/v1/ops/packages/:package_id/gates/:gate_key — gate-specific reviewer decision with evidence or rationale.
- POST /api/v1/ops/packages/:package_id/release — OWNER-only BOOKABLE transition; the database trigger verifies all ten gates and owner-role evidence.
- POST /api/v1/ops/packages/:package_id/withdraw — OWNER-only withdrawal from BOOKABLE and reset of owner release approval.
- GET /api/v1/supplier/profile, /evidence, /rates and /quote-requests — scoped to one ACTIVE supplier and its linked FORTRESS principal/contact.
- POST /api/v1/supplier/quote-responses — supplier-scoped quote submission with server-calculated line totals and no customer PII.
- GET /api/v1/customer/profile, /enquiries, /bookings and /consents — own-account records only.
- GET /api/v1/customer/bookings/:booking_id/itinerary — accepted quote lines for the customer's own booking; no supplier costs or private supplier data.
- GET /api/v1/customer/bookings/:booking_id/readiness — own traveller names and checklist states only; no document bytes or private object keys.
- GET /api/v1/customer/groups — groups where the principal is organiser or joined member.
- GET /api/v1/groups/:group_id/summary, /contributions and /payment-schedule — group access is verified server-side; organisers see group contribution totals while members see only their own contribution entries.

The API resolves the signed session through the IZAKHONO-internal FORTRESS session introspection contract, checks the configured ALLSPORT tenant, maps the FORTRESS subject to an active app principal and explicit ALLSPORT role grants, and fails closed when FORTRESS is unavailable. Supplier access additionally requires an OWNER-granted, non-expired access row, an ACTIVE supplier, a matching active supplier contact and the supplier's SUPPLIER_USER role. The supplier principal is bound to one supplier organisation. Revoked access may be reactivated only by an OWNER after the same checks pass. Customer and group reads are scoped to the authenticated principal; group organisers do not receive another traveller's private documents or individual contribution entries. Cookie-authenticated writes require exact-origin and CSRF cookie/header equality. Supplier prospect creation and its redacted audit event are one database transaction. Supplier transitions require reasons; VERIFIED requires accepted current evidence; APPROVED/ACTIVE require an OWNER-created scoped approval. Package gate reviews are separated by functional role, and BOOKABLE release is OWNER-only and remains subject to the PostgreSQL trigger.

**Audience gate:** the current FORTRESS Identity source defaults to the Creator audience. ALLSPORT must receive a separately registered `allsport-tours-api` audience or an equivalent FORTRESS-approved relying-party configuration. A Creator-only token must not be reused. No unsigned identity headers or browser-supplied roles are trusted.

No endpoint is production-live. The API has not been deployed, its database migrations have not been applied through IZAKHONO, and the owner principal/role mapping has not been provisioned.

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


## Customer and group travel routes (planned)

Customer routes require a FORTRESS principal and strict own-record checks. Group organiser permissions do not grant access to another traveller's private documents or profile data.

- GET/PATCH /api/v1/customer/profile
- GET/POST /api/v1/customer/enquiries
- GET /api/v1/customer/quotes/:quote_id
- POST /api/v1/customer/quotes/:quote_id/accept
- GET /api/v1/customer/bookings
- GET /api/v1/customer/bookings/:booking_id/itinerary
- GET/POST /api/v1/customer/bookings/:booking_id/travellers
- GET /api/v1/customer/bookings/:booking_id/readiness
- GET/POST /api/v1/customer/bookings/:booking_id/support-cases
- GET/POST /api/v1/customer/consents
- GET /api/v1/groups/:group_id/summary
- POST /api/v1/groups/:group_id/invitations
- POST /api/v1/group-invitations/:token/accept
- GET /api/v1/groups/:group_id/contributions
- GET /api/v1/groups/:group_id/payment-schedule

Invitation tokens are random, single-use, hashed at rest, time-limited and bound to the invited email and accepting FORTRESS principal. Group-sharing consent is required before membership acceptance. Raw invitation tokens must never appear in logs.

## GroupPay funding rules (planned)

A schedule is a dated obligation, not evidence of money received. Schedule funded amounts must be derived from an append-only funding ledger linked to succeeded iKhokha transaction records. Each group contribution must identify a joined group member, match the payment transaction's amount and currency, and be attributed to that member. A schedule cannot be marked funded or paid to a supplier without a complete funding ledger and supplier settlement evidence respectively.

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
