# IZA RIDE — Product readiness

## Implemented
- Dedicated product package, PostgreSQL schema, domain rules and dispatch eligibility.
- NAV fail-closed provider eligibility, passenger identity gate, ZAR-cent fare calculation, trip lifecycle and settlement calculation.
- Dispatch candidate filtering for provider status, driver credentials, vehicle verification, capacity, roadworthy status, insurance and operating permits.
- Persistence model for dispatch offers, location updates and emergency actions.
- Passenger, driver and fleet responsive PWA shell with explicit offline/preview states.
- Operations/API contract and IZAKHONO-native runtime adapter boundary.
- Runtime tests for FORTRESS authentication/authorization/audit, server-derived tenant identity, NAV clearance freshness and fail-closed capability checks.

## Security hardening in the follow-on review branch
- Added a forward PostgreSQL migration that applies forced row-level security to all 16 IZA RIDE tenant tables; the server must set transaction-local `app.tenant_id` only after FORTRESS authorization.
- Added composite tenant/payment referential integrity for ledger entries and append-only audit mutation guards.
- Hardened NAV, driver-licence and vehicle-compliance timestamp validation; malformed or stale values fail closed.
- Bound audit tenant, actor, action, resource and correlation fields to the authenticated FORTRESS principal, preventing caller-supplied event data from replacing trusted scope.
- Added a disposable PostgreSQL 16 CI acceptance test using a non-superuser role. This validates source migrations only; it does not apply them to an IZAKHONO-owned production database.

## Still required before a live pilot
1. Bind adapters to the actual IZAKHONO-owned FORTRESS, NAV, PostgreSQL, routing, notification, safety and IZAKHONO Pay services.
2. Implement authenticated server endpoints; the browser shell currently expects endpoints and fails closed when absent.
3. Complete NAV provider and passenger identity evidence integrations.
4. Implement transactional dispatch offers, acceptance arbitration, routing/ETA and location streaming.
5. Connect IZAKHONO PAY/iKhokha payment intents, signed webhooks, refunds and reconciliation.
6. Staff safety escalation and test SOS acknowledgement/incident handling.
7. Complete driver/fleet onboarding and controlled evidence storage.
8. Apply migrations to owned PostgreSQL; test tenant isolation, idempotency, backup/restore and rollback.
9. Complete South African regulatory, insurance and privacy review.

## Runtime status semantics
- `blocked`: one or more required native adapters are absent.
- `configured_unverified`: adapter surface exists, but deployment and independent acceptance evidence are not established.
- `degraded`: a configured dependency health check failed.
- `verified/healthy`: reserved for the owned-runtime release verifier after exact-artifact, NODE identity, runtime-host, security, backup/restore, rollback and end-to-end evidence passes.

## Explicit non-claims
The PWA shell is not a live ride-hailing service. No public bookings, driver dispatch, live maps, payment collection, emergency response, production database migration or public deployment is claimed. Proposed pricing remains unapproved configuration.

## Server API and dispatch foundation added

- Implemented FORTRESS-gated quote, booking, ride read and transition endpoints using tenant-scoped PostgreSQL transactions.
- Added idempotent booking and payment-webhook processing, including concurrent-key conflict handling.
- Added driver/fleet access, driver availability/location, NAV-gated dispatch offer generation/acceptance, fleet compliance and operations queue routes.
- Added SOS action recording while explicitly returning `responseStaffed: false`; no staffed emergency response is claimed.
- Added tenant-composite NAV-provider foreign keys in migration 0004.

Still required before a live pilot: bind all adapters to real IZAKHONO-owned services; run migrations 0001–0004 in staging; verify iKhokha live merchant credentials and reconciliation; test end-to-end dispatch/payment/settlement; staff and test emergency escalation; verify NODE/HOST release, backup/restore and rollback; and complete South African regulatory, insurance and privacy review. No live service is claimed.

## Further server and passenger-flow work

- Added an owned Node HTTP adapter that serves only the explicit PWA asset allowlist and passes API requests to the injected handler. It requires IZAKHONO runtime adapters at construction and has body-size limits and security headers.
- Connected the passenger UI to address-based quotes through IZAKHONO-owned place resolution; driver and fleet access buttons now use the implemented POST routes.
- Added ride class and seat-capacity persistence, with dispatch capacity filtering.
- Added idempotent iKhokha payment-intent creation with server-side checkout-host allowlisting; verified payment webhooks post gross/refund ledger entries and audit events without accepting client payment claims.
- Made SOS actions idempotent and retained an explicit `responseStaffed: false` result.

Still required: provide the actual IZAKHONO-owned adapter binding module; mount the HTTP server on the owned HOST/NODE runtime; run migrations 0001–0006 in staging; verify live iKhokha, routing, NAV and FORTRESS integrations; test settlement/reconciliation, backups, restore and rollback; staff emergency escalation; and complete South African regulatory, insurance and privacy review. No live service is claimed.
