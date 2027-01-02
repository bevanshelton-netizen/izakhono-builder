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

## Authenticated API and dispatch implementation

The server handler in `src/http-api.mjs` implements FORTRESS-gated quote and booking routes, tenant-scoped PostgreSQL transactions, idempotent booking, participant-scoped ride reads, controlled trip transitions, driver and fleet access checks, driver availability and location, dispatch-offer generation and response, fleet compliance reads, operations dispatch queue, SOS action recording and signed iKhokha webhook verification/application. It uses injected IZAKHONO-native adapters and does not assume vendor endpoints or credentials.

Every database transaction sets both `app.tenant_id` and `app.actor_subject` transaction-locally from the verified FORTRESS principal before tenant queries. The latter is required by the database audit-actor trigger. The signed iKhokha webhook uses a restricted system actor after signature verification. Dispatch candidates are checked against fresh NAV clearance, identity, licence, professional permit, vehicle verification, roadworthy status, insurance and operating permit. Radius, offer TTL and candidate cap come from IZAKHONO dispatch configuration, not browser input.

The webhook adapter must verify the original request signature and return a verified event envelope. The handler validates tenant, event identity, currency, amount and payment reference, then applies the event idempotently. This is not proof of live merchant activation.

## Implemented HTTP routes

The current handler exposes `GET /api/health`; `POST /api/v1/rides/quotes`; `POST /api/v1/rides`; `GET /api/v1/rides/:id`; `POST /api/v1/rides/:id/transitions`; `POST /api/v1/rides/:id/payment-intent`; `POST /api/v1/driver/access`; `POST /api/v1/driver/availability`; `POST /api/v1/driver/location`; `POST /api/v1/dispatch/offers/:id/respond`; `POST /api/v1/ops/dispatch/:rideId/offers`; `GET /api/v1/ops/dispatch`; `POST /api/v1/fleet/access`; `GET /api/v1/fleet/compliance`; `POST /api/v1/rides/:id/emergency`; and `POST /api/v1/payments/ikhokha/webhook`. Address resolution and routing are delegated to IZAKHONO's routing adapter. Checkout URLs must match the configured iKhokha host allowlist.

Migration 0004 enforces tenant-composite NAV provider references; migration 0005 stores ride class and passenger capacity. CI applies every migration in lexical order to disposable PostgreSQL 16 before the non-superuser RLS acceptance test.

## Fare acceptance and booking confirmation

A booking request must include the exact accepted amount in ZAR minor units, the current pricing version and the quote expiry timestamp returned by the quote endpoint. The server recomputes the route and fare inside the booking transaction and rejects changed pricing, missing acceptance or expired quotes. The passenger PWA displays the estimate and requires an explicit confirmation action before submitting a booking with an idempotency key. Retries reuse the same key and return the original booking result.
