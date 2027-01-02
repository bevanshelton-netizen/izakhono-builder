# IZA RIDE — IZAKHONO Mobility

IZA RIDE is IZAKHONO's own ride-hailing, fleet and passenger-mobility platform. It is a separate product from Ride2Real.

## Product surfaces
- Passenger: account, identity verification, saved places, fare quote, booking, trip state, emergency support, receipts and trip history.
- Driver: identity and licence checks, NAV provider clearance, vehicle assignment, availability, dispatch offers, trip lifecycle, earnings and payout statements.
- Fleet partner: fleet onboarding, driver recruitment, vehicle roster, compliance expiry, trip performance and settlement reporting.
- Operations: dispatch oversight, provider approval/suspension, safety incidents, fare configuration, refunds, audit trail and operational analytics.

## Mandatory NAV provider gate
NAV is the system of record for every service provider. Drivers, fleet operators and subcontracted transport providers must have a current NAV provider identity, verified identity and required documents, signed agreements, approved service permissions and active compliance status before they can receive trips or payments. Missing, expired, suspended or unverifiable NAV status fails closed.

Passenger identity must be verified before a paid booking. Sensitive identity evidence is never exposed to drivers or other passengers.

## Commercial rules
The initial planning proposal was 8% platform commission and R2 passenger booking fee. These are configurable proposals, not hard-coded prices or approved production rates. All charges must be disclosed before booking confirmation. Tips are accounted for separately and credited in full to the driver, subject to payment-provider settlement capability.

## Architecture
- IZAKHONO-owned runtime and PostgreSQL are the production target.
- FORTRESS supplies authentication, authorization, tenant boundaries, secrets, audit and risk controls.
- NAV supplies mandatory provider onboarding and status.
- IZAKHONO Pay / iKhokha is the preferred payment path; credentials remain server-side.
- Dispatch, fare calculation, trip state and ledger posting are server-authoritative.
- All money is stored in integer minor units (ZAR cents).
- State-changing API operations require idempotency and an audit event.
- No external hosting, maps, identity, payment or messaging service is assumed to be available. Integrations must be explicitly configured and health-checked by IZAKHONO.

## Initial service area
Rustenburg is the proposed pilot area, subject to transport regulatory readiness and confirmed driver/vehicle supply. Do not enable public booking until operating licences, platform obligations, insurance, driver credentials, vehicle roadworthiness and safety processes have been independently verified.

## Release gates
1. Migrations applied and backup/restore tested on IZAKHONO-owned PostgreSQL.
2. FORTRESS authentication and tenant/RBAC policy verified.
3. NAV provider checks fail closed and have integration tests.
4. Driver and vehicle compliance workflows verified.
5. Dispatch, fare, cancellation, trip completion and settlement tested end-to-end.
6. iKhokha live merchant credentials and signed webhook verification confirmed.
7. Emergency support, incident handling, audit and refund workflows tested.
8. South African regulatory/legal review completed for the operating model and pilot geography.
9. Production DNS, TLS, monitoring, alerting and rollback verified on IZAKHONO-owned runtime.

A generated UI, passing unit tests or a preview URL is not proof of production readiness.
