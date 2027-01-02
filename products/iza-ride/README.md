# IZA RIDE — IZAKHONO Mobility

IZA RIDE is IZAKHONO's own ride-hailing, fleet and passenger-mobility platform. It is separate from Ride2Real.

## Product surfaces
- Passenger: identity verification, saved places, fare quote, booking, trip state, emergency support, receipts and trip history.
- Driver: identity and licence checks, NAV clearance, vehicle assignment, availability, dispatch offers, trip lifecycle and earnings.
- Fleet partner: fleet onboarding, driver recruitment, vehicle roster, compliance expiry, trip performance and settlement reporting.
- Operations: dispatch oversight, provider approval/suspension, safety incidents, fare configuration, refunds and audit.

## NAV — mandatory provider network

NAV is the authoritative IZAKHONO provider registry and coordination layer for IZA RIDE. Driver, fleet and subcontracted providers are onboarded and verified in NAV first; IZA RIDE must not create a parallel provider identity or accept a provider ID supplied by a passenger, driver browser or fleet client. The provider ID is resolved from the tenant-scoped stored profile and the live NAV response must return that same ID.

The live clearance response must establish all of the following before a provider can access IZA RIDE work: provider type (driver, fleet or subcontractor), verified identity, active compliance, no suspension, signed agreement reference, current evidence reference, explicit iza_ride permission, unexpired validity and a status check no older than five minutes. Any mismatch, missing field, suspension, expiry, stale response or NAV outage denies the action. NAV references are metadata only; identity documents, biometrics and other sensitive evidence stay in their protected source systems.

NAV remains responsible for provider registration, document and business verification, agreements/SLAs, permissions, service-request traceability, performance/cost/quality monitoring, suspension and removal. IZA RIDE consumes NAV decisions and records trip/dispatch outcomes; it does not override NAV approval. This includes specialist providers such as tracking, communications, vehicle maintenance, hardware installation and emergency-response partners when those services are activated. No such specialist service is represented as active until its NAV registration, agreement, permission and operational readiness are verified.


Passenger identity must be verified before a paid booking. Sensitive identity evidence is never exposed to drivers or other passengers.

## Commercial rules
The initial planning proposal was 8% platform commission and R2 passenger booking fee. These are configurable proposals, not approved production rates. All charges must be disclosed before booking confirmation. Tips are accounted for separately and credited in full to the driver, subject to settlement capability.

## Architecture
- IZAKHONO-owned runtime and PostgreSQL are the production target.
- FORTRESS supplies authentication, authorization, tenant boundaries, secrets policy and audit.
- NAV supplies mandatory provider onboarding and status.
- IZAKHONO Pay / iKhokha is the preferred payment path; credentials remain server-side.
- Dispatch, fare calculation, trip state and ledger posting are server-authoritative.
- Money is stored in integer minor units (ZAR cents); state changes require idempotency and audit.
- No external hosting, maps, identity, payment or messaging service is assumed to be available.

## IZAKHONO-native runtime contract
`src/runtime-contract.mjs` defines provider-neutral adapter requirements for FORTRESS, NAV, PostgreSQL, routing, IZAKHONO Pay/iKhokha, safety, notifications and fare configuration. Tenant identity comes only from verified FORTRESS context. FORTRESS must explicitly allow each action; NAV freshness and service permission are checked again locally. Missing capabilities fail closed.

Adapter presence or a database ping does not prove deployment. The runtime remains `configured_unverified` until the independent owned-runtime release verifier supplies durable evidence for the exact artifact, logical NODE identity and runtime-host reference.

## Initial service area
Rustenburg is the proposed pilot area, subject to regulatory readiness and confirmed driver/vehicle supply. Public booking remains disabled until operating licences, platform obligations, insurance, driver credentials, vehicle roadworthiness and safety processes are independently verified.

## Release gates
1. Apply migrations to IZAKHONO-owned PostgreSQL and test backup/restore.
2. Verify FORTRESS authentication, tenant isolation and RBAC.
3. Verify NAV provider checks and identity evidence.
4. Test driver/vehicle compliance and transactional dispatch.
5. Test fares, cancellation, trip completion and settlement end-to-end.
6. Confirm iKhokha merchant credentials, signed webhooks, refunds and reconciliation.
7. Staff and test safety escalation, SOS acknowledgement and incident handling.
8. Complete South African transport-law, operating-licence, insurance and privacy review.
9. Verify owned-runtime DNS, TLS, monitoring, alerting and rollback.

A generated UI, passing unit tests or a preview URL is not proof of production readiness.

## Server API

The authenticated server handler is implemented in `src/http-api.mjs`. It requires FORTRESS, NAV, identity, PostgreSQL, routing, payment, safety, notification and fare/dispatch configuration adapters. Tenant and actor context are transaction-local and server-derived. Migration 0004 strengthens NAV provider foreign-key isolation across tenants. The handler must be mounted on IZAKHONO-owned HOST/NODE only after real adapter binding and independent release verification.

## Runtime and HTTP adapter

`server.mjs` provides an owned Node HTTP adapter for the mobile PWA and authenticated API. It serves a strict asset allowlist, forwards API requests to `createRideApi`, and requires the actual IZAKHONO-native adapters to be injected by the owned HOST/NODE runtime. It does not bundle external hosting or payment credentials.

The current database migration chain is 0001–0007, including tenant-scoped single-use fare quote tokens. CI applies the full ordered chain to disposable PostgreSQL 16 and runs the tenant RLS acceptance test using a non-superuser role.


## Owned PostgreSQL

`src/postgres-adapter.mjs` provides a transaction-safe PostgreSQL adapter using the Pool implementation injected by the IZAKHONO HOST/NODE runtime. It refuses superuser or `BYPASSRLS` database roles, applies bounded query/transaction timeouts and exposes rollback-safe tenant transactions. Database credentials are supplied only by the runtime secret store; none are committed here.


## HOST/NODE composition root

`runtime.mjs` is the server-side composition root. It combines the injected IZAKHONO-native service adapters with the owned PostgreSQL adapter, refuses to construct a runtime when required capabilities are missing, and refuses to start if the PostgreSQL role is superuser or has `BYPASSRLS`. It does not claim production readiness merely because the server can start.


The runtime health gate now also requires all seven ordered migrations to be recorded in `ride_schema_migrations`. The database adapter will not report healthy when the schema is incomplete or when the application role is superuser/`BYPASSRLS`.
