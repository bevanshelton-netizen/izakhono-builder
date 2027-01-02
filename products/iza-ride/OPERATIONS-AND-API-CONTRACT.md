# IZA RIDE — Operations and API contract

## Security boundary
Every request is authenticated by FORTRESS. Tenant and role come from verified security context, never client-supplied fields. Every query is tenant-scoped. Private identity documents and licence evidence remain in controlled storage; APIs return verification state and expiry only. Support and dispatch roles receive minimum trip data. Owner access is audited.

## Passenger booking
Verify passenger identity and active account; reject paid bookings otherwise. Validate coordinates and service area. Calculate and persist a server-authoritative quote in ZAR cents with pricing version, expiry and disclosed fee breakdown. Require an idempotency key; identical retries return the original response and mismatched reuse is rejected. Create the trip, event and audit record in one transaction.

## Dispatch
Only NAV-cleared providers with current driver licence/professional permit, active verified vehicle, roadworthy status, operating permit and insurance may receive offers. Enforce availability and seat capacity. Rank by pickup distance; use verified ETA only when IZAKHONO-owned routing is healthy. Missing or stale NAV excludes the candidate. Offers expire and are recorded; transactional compare-and-set ensures only one driver wins.

## Trip lifecycle
Allowed path: requested to dispatching to accepted to driver_arriving to in_progress to completed. Cancellation is allowed only before start. Disputes may be opened after start or completion. Every transition checks current state, appends event and audit evidence, and is idempotent. Clients cannot set status directly.

## Location and safety
Location updates require authenticated driver, active trip or explicit availability session, valid coordinates, bounded accuracy and server timestamp. Retention follows approved privacy schedule. SOS creates high-priority emergency action and incident for staffed IZAKHONO operations. Do not advertise emergency response as active until staffing, escalation and contact channels are tested.

## Payments and ledger
Only IZAKHONO Pay/iKhokha is configured. Server creates payment intents; verify webhook signatures and event identity before state changes. Never trust client payment success. Payment and ledger writes are idempotent. Gross fare, commission, driver earning, tips, refunds and adjustments are separate balanced entries in ZAR cents. Proposed 8% commission and R2 booking fee await approval; tips are outside commission.

## Minimum API surface
POST /v1/rides/quotes — passenger fare quote. POST /v1/rides — verified passenger booking. GET /v1/rides/:id — participant or authorized operations. POST /v1/driver/availability — verified NAV-cleared driver. POST /v1/dispatch/offers/:id/respond — assigned driver. POST /v1/rides/:id/transitions — server-authorized lifecycle. POST /v1/driver/location — authenticated driver location. POST /v1/rides/:id/emergency — SOS/safety. POST /v1/payments/ikhokha/webhook — signed webhook only. GET /v1/fleet/compliance — fleet-scoped compliance. GET /v1/ops/dispatch — audited dispatch role.

These are contracts, not claims that deployed endpoints currently exist.

## Release sequence
Build and test adapters against IZAKHONO FORTRESS, NAV, PostgreSQL, routing/location, notifications and iKhokha. Apply migrations in staging, validate rollback and backup restore, run security and tenant-isolation tests, then complete regulatory and safety sign-off before live passenger launch. No promotion on mock credentials or unverified dependencies.

## PostgreSQL tenant isolation

Migration `0003_tenant_isolation.sql` enables and forces row-level security on every tenant-owned ride table. The trusted API must begin a database transaction only after FORTRESS authorization, then set the verified tenant context transaction-locally with `SET LOCAL app.tenant_id = '<FORTRESS tenant UUID>'`. Never derive this setting from a request header, URL parameter or body. The application database role must not be a superuser and must not have `BYPASSRLS`; migrations and tenant bootstrap use a separate privileged role. A missing tenant setting returns no tenant rows. Ledger payment references are composite tenant/payment foreign keys to prevent cross-tenant payment linkage.

The adapter contract is an integration boundary, not a deployed API. FORTRESS, NAV, identity, PostgreSQL, routing, IZAKHONO Pay, safety and notifications must be connected to their IZAKHONO-owned services and independently verified before any route can accept live requests.

## Authenticated API implementation status

The server handler in `src/http-api.mjs` now implements the FORTRESS-gated quote and booking routes, tenant-scoped PostgreSQL transactions, idempotent booking, participant-scoped ride reads, controlled trip transitions, driver/fleet access checks, driver availability and location, dispatch-offer generation and response, fleet compliance reads, operations dispatch queue, SOS action recording and signed iKhokha webhook verification/application. It uses the injected IZAKHONO-native adapters; it does not create its own credentials or assume a provider endpoint.

Every database transaction sets `app.tenant_id` from the verified FORTRESS principal using transaction-local `set_config`, before issuing tenant data queries. Dispatch candidates are loaded from the tenant database, checked against fresh NAV clearance, driver identity, professional permit, licence, vehicle verification, roadworthy status, insurance and operating permit, then offered in nearest-first order under a locked trip transaction. Dispatch policy (radius, candidate cap and offer TTL) is supplied by IZAKHONO configuration, not browser input.

The iKhokha webhook adapter must verify the original request signature and return a verified event envelope. The handler then validates tenant, currency, amount and payment reference and records the event idempotently in the tenant ledger transaction. A verified webhook is not equivalent to live merchant activation.
