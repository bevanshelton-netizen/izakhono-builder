# IZA RIDE — Product readiness

## Implemented in this foundation
- Dedicated product package, database schema and testable domain rules.
- NAV fail-closed eligibility, passenger identity gate, fare calculation in integer ZAR cents, trip lifecycle and settlement calculation.
- Dispatch candidate filtering with location-distance ranking and driver, vehicle, permit, roadworthy and insurance checks.
- Persistence model for dispatch offers, location updates and emergency actions.
- Passenger, driver and fleet responsive PWA shell with explicit offline/preview states; no fake booking, payment or live-driver claims.
- Operations/API contract and owned-infrastructure integration boundaries.

## Still required for a live pilot
1. Bind the product to the actual IZAKHONO-native Builder and WebStart/owned runtime publication pipeline.
2. Implement authenticated server endpoints and FORTRESS tenant/RBAC enforcement; the browser shell currently expects endpoints and fails closed when absent.
3. Connect NAV provider and passenger identity adapters; verify current status and evidence.
4. Add transactional dispatch offers, acceptance arbitration, route/ETA integration and location streaming.
5. Connect IZAKHONO PAY/iKhokha payment intents, signed webhooks, refunds and reconciliation.
6. Build staffed safety escalation, SOS acknowledgement and incident handling.
7. Add fleet/driver onboarding, document upload and controlled evidence storage.
8. Apply migrations to owned PostgreSQL and test tenant isolation, idempotency, backup/restore and rollback.
9. Complete South African transport-law, operating-licence, insurance and privacy review before public launch.

## Explicit non-claims
The PWA shell is not a live ride-hailing service. No public bookings, driver dispatch, live maps, payment collection, emergency response, production database migration or public deployment is claimed by this repository change. Proposed pricing remains unapproved configuration.