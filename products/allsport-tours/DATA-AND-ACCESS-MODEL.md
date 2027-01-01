# ALLSPORT TOURS — Data and Access Model

## Ownership boundaries

- FORTRESS/GUARDIAN owns authentication, credentials, session security and privileged access policy.
- The ALLSPORT database stores only the FORTRESS subject identifier and application-level role grants.
- Supplier records are visible only to authorised internal staff and the supplier's explicitly scoped portal users.
- Customer and traveller records are visible only to the customer, explicitly authorised group organiser where consented, and assigned staff with a legitimate operational purpose.
- Traveller documents live as encrypted private objects in IZAKHONO storage. PostgreSQL stores object references, hashes, expiry and access metadata, not document bytes.
- Audit metadata must be redacted. Do not place identity numbers, passport numbers, card data, secrets or full document contents in audit records.

## Core aggregates

| Aggregate | Root | Main children | Control |
|---|---|---|---|
| Event catalogue | sporting_events | sports, destinations | source and last-checked evidence |
| Supplier | suppliers | evidence, terms, ticket rights | evidence review and lifecycle |
| Package | travel_packages | versions, components, release gates | ten-gate bookability trigger |
| Enquiry | customer_enquiries | quotes, quote lines | consent and assigned consultant |
| Group | trip_groups | members, contribution ledger | organiser scope and ledger audit |
| Booking | bookings | payment transactions | accepted terms and fulfilment state |
| Traveller | traveller_profiles | encrypted document references | least privilege and retention |
| Audit | audit_events | — | append-only application policy |

## Monetary model

- Use numeric(18,2) for money, never binary floating point.
- Every monetary value carries an ISO 4217 currency code.
- Persist supplier costs, taxes, fees, FX buffer, payment costs, contingency and customer total separately.
- Persist quote versions; do not mutate an issued quote in place.
- Group contributions are ledger entries, not a single editable balance.
- Payment webhook processing must be idempotent using provider event references and an application idempotency key.
- No cardholder data or payment secrets are stored.

## Bookability enforcement

A package can enter BOOKABLE only after all ten release gates are present and evidenced: event authority, ticket rights, supplier availability, travel components, visa feasibility, insurance, costing, customer terms, payment rails and owner approval.

Every passed gate must include an evidence reference, reviewer and review timestamp. Not-applicable gates require a written rationale. Owner approval additionally requires the reviewer to hold the OWNER role and match the package's release approver. Once a package is bookable, its gates cannot be deleted or weakened until the package is withdrawn from bookable status.

The application service must enforce the same policy before attempting the database transition. The database trigger is a second line of defence, not a substitute for service-layer authorization.

## Migration and activation

The migration is a source artifact only. It has not been applied to a database. Apply through the IZAKHONO migration runner after review, backup verification and a non-production rehearsal. Seeded role IDs are stable constants; the first OWNER principal and role grant must be provisioned through the FORTRESS-backed owner bootstrap flow, never by a public endpoint.
