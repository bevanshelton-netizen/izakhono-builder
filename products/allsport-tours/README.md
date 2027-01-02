# ALLSPORT TOURS

**MORE THAN THE MATCH.**

The match is the centrepiece. The city is part of the experience. The journey is the product.

ALLSPORT TOURS is a South African-origin, global, multi-sport travel business. This product is designed as an IZAKHONO-owned application: mobile-first, privacy-by-design, PostgreSQL-backed and provider-neutral.

## Product boundaries

- Public discovery and enquiry are available before supplier approval.
- A package cannot become BOOKABLE until every required supplier, ticket right, inventory allocation, travel component, insurance/compliance item, cancellation term and commercial approval is evidenced.
- Supplier records are untrusted until verified and approved.
- No customer funds are used as unrestricted working capital.
- Customer instalments are reconciled to supplier due dates and refund exposure.
- No payment provider is activated until merchant ownership, credentials, webhook verification and refund handling are tested. iKhokha is the preferred South African gateway.
- No paid third-party dependency is required by this source package.

## Experience tiers

1. DISCOVERY — accessible group travel and practical accommodation/transport.
2. COMFORT — good hotels, convenient travel and organised transfers.
3. PREMIUM — upgraded hotels, premium seating and curated access.
4. LUXURY — five-star stays, VIP hospitality and private transfers.
5. BESPOKE — private aviation, charter, yachts, private residences and concierge.

Every tier retains the sport, destination, city and cultural experience. Tiers distinguish comfort, access, exclusivity and convenience.

## Core modules

- Public destination, sport and event discovery
- Customer enquiry and interest registration
- Package and itinerary authoring
- Supplier/partner CRM and evidence register
- Ticket rights and inventory controls
- Quote comparison and supplier cost ledger
- Package pricing, margin and contribution gates
- Customer profiles and group travel management
- Booking lifecycle and document checklist
- GroupPay allocations and payment milestones
- iKhokha payment adapter boundary
- Visa feasibility/support workflow (not visa/legal advice)
- Traveller safety, emergency contacts and incident log
- Compliance, consent, audit and data retention
- Owner dashboard, reporting and exports

## Application lifecycle

Supplier: PROSPECT → CONTACTED → RESPONDED → DOCUMENTS_REQUESTED → UNDER_REVIEW → VERIFIED → APPROVED → ACTIVE → PERFORMANCE_MONITORING; SUSPENDED/REJECTED are terminal operational restrictions.

Package: DRAFT → SUPPLIER_QUOTING → VISA_FEASIBILITY → INTEREST_ONLY → READY_FOR_APPROVAL → BOOKABLE → CLOSED.

Booking: ENQUIRY → QUOTED → AWAITING_CUSTOMER → AWAITING_FUNDS → SUPPLIER_CONFIRMATION → CONFIRMED → TRAVEL_READY → COMPLETED; cancellation/refund states are separately tracked.

## Release gates

This branch is a foundation and implementation candidate, not a live booking service. Production promotion requires:
- Native IZAKHONO Builder execution and owned runtime binding verified
- PostgreSQL migration, backup and restore test
- Authentication, role and tenant isolation tests
- FORTRESS security review, CSRF/rate-limit/session controls
- Privacy notice, consent records, retention and deletion workflow
- Supplier evidence and package-bookability negative tests
- iKhokha sandbox/live merchant verification and signed webhook tests
- End-to-end enquiry-to-confirmation and refund tests
- HTTPS, monitoring, alerting, rollback and incident runbook
- Public domain and legal business particulars verified

## Build

The application runtime is intentionally not bound to an external SaaS host. The schema targets PostgreSQL. Apply the ordered migrations 0001–0005 beginning with `migrations/0001_initial_schema.sql`; do not apply the root schema separately as well. Public enquiry collection remains disabled until an approved privacy notice is configured server-side and the visitor acknowledges it. Runtime adapters must be provided by IZAKHONO HOST / DATA / AUTH / FORTRESS before production promotion.

## Private operations workspace

The first operations interface is in `operations/`. It provides role-gated, tenant-scoped views for enquiries, suppliers and booking records plus aggregate counts. The access token is held only in page memory and sent only to same-origin `/api` endpoints; it is not written to browser storage. The initial supplier action creates a PROSPECT record only. The interface is source code, not a live service: reverse-proxy, IZAKHONO AUTH, PostgreSQL and private runtime bindings must be verified before activation. Dashboard sections respect API role permissions independently. Production requires PostgreSQL TLS (`PGSSL=true`) with certificate verification. The current FORTRESS Identity reference issuer is not yet compatible with the AllSport RS256/audience contract; see [RUNTIME-BINDING-STATUS.md](./RUNTIME-BINDING-STATUS.md) for the exact blockers and [FORTRESS-IDENTITY-ADAPTER-ADR.md](./FORTRESS-IDENTITY-ADAPTER-ADR.md) for the proposed native issuer contract, session revocation requirements and AllSport-specific role resolution. Run `npm run check` to include its static checks.
