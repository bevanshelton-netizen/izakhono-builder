# IZA RIDE — Product readiness

## Implemented in the repository

### Product and passenger experience
- Passenger, driver and fleet mobile-first PWA surfaces.
- Address-based quote flow through an injected IZAKHONO-owned place-resolution/routing adapter.
- Explicit fare confirmation before booking: a tenant- and passenger-bound database quote token is single-use and expiring; amount, pricing version, route and ride class are revalidated server-side.
- Idempotent ride creation and retry-safe confirmation.
- Post-booking iKhokha checkout-link handoff when the configured IZAKHONO Pay adapter returns an approved HTTPS checkout host.
- Driver access, availability controls, a live NAV-gated dispatch offer inbox with accept/decline actions, active-trip status and controlled arriving/start/complete lifecycle actions; explicit one-time driver GPS sharing; fleet access status view.
- Passenger ride status refresh after a booking request. No fake live-driver or live-map state is shown.

### Server API
- FORTRESS-authorized quote, booking, participant-scoped ride read and controlled trip transition routes.
- Driver and fleet access checks; driver availability and location updates.
- NAV-authoritative provider gates for drivers and fleets: exact tenant-ID and provider-ID match, provider type, identity verification, active compliance, explicit non-suspension, signed agreement/evidence references, iza_ride permission and five-minute freshness are checked before provider actions and dispatch eligibility.
- Fleet compliance and operations dispatch queue reads.
- iKhokha payment-intent creation, signed webhook verification/application, idempotent payment-event handling and gross/refund ledger entries.
- Idempotent SOS action and incident persistence. The API reports responseStaffed=false; it does not claim human acknowledgement or staffed emergency response.

### Owned runtime and database controls
- server.mjs serves a strict PWA asset allowlist and forwards API requests to the handler.
- runtime.mjs is the IZAKHONO HOST/NODE composition root. It requires native service adapters and refuses to start if the PostgreSQL role is unsafe or the complete schema is missing.
- src/postgres-adapter.mjs provides injected-Pool transactions with COMMIT/ROLLBACK, connection release and bounded query/transaction timeouts.
- Every API transaction sets app.tenant_id and app.actor_subject from verified FORTRESS context.
- PostgreSQL RLS is enabled and forced on tenant-owned tables; tenant-composite foreign keys protect payment and NAV references; audit events are append-only and actor-bound.
- Migrations 0001–0007 create the product schema, security controls, ride type/capacity, schema-readiness marker and tenant-scoped single-use fare quote tokens.
- CI applies the complete migration chain to disposable PostgreSQL 16 and runs acceptance tests with a non-superuser, non-BYPASSRLS role.

## Still required before a live pilot

1. Bind the adapter contract to the actual IZAKHONO-owned FORTRESS, NAV provider registry/clearance, passenger identity, routing/geocoding, I-Pay/iKhokha, safety, notification and configuration services. NAV decision enforcement is implemented in the product boundary; the actual live NAV service binding is not yet verified.
2. Implement the automatic dispatch trigger/worker and operational retry policy. The operations dispatch endpoint can create offers; a scheduled/automatic dispatch worker is not yet claimed.
3. Complete live driver/fleet onboarding, controlled document storage, provider suspensions and compliance renewal workflows.
4. Complete route/ETA and live location streaming integration, including privacy retention and access policy.
5. Verify live iKhokha merchant binding, payment-link round trip, signed webhook, refunds, settlement and reconciliation. No real-money transaction is claimed.
6. Staff the safety escalation path, verify acknowledgement channels and test incident handling. SOS database recording alone is not emergency response.
7. Apply migrations 0001–0007 to IZAKHONO-owned staging PostgreSQL; verify backup/restore, tenant isolation, idempotency, load, monitoring and rollback.
8. Complete South African transport-law, operating-licence, driver permit, vehicle roadworthiness, insurance, POPIA and consumer-pricing review for the Rustenburg pilot.
9. Mount the server on the owned HOST/NODE runtime, verify exact artifact and service bindings, and complete independent release acceptance before public access.

## Runtime status semantics

- blocked: required native adapters are missing.
- configured_unverified: adapters exist but production deployment/acceptance evidence is absent.
- degraded: database or a required dependency health check failed.
- verified/healthy: only the independent owned-runtime release verifier may set this after exact-artifact, NODE identity, HOST route, security, backup/restore, rollback and end-to-end evidence passes.

## Explicit non-claims

The repository implementation and CI success are not a live ride-hailing service. No public deployment, live driver dispatch, live maps, payment collection, staffed emergency response, production migration or legal operating authority is claimed. Proposed commercial pricing remains unapproved configuration.


## NAV binding clarification

The IZAKHONO NAV product in `products/izakhono-nav` is a separate voice-navigation engine for routing, place search and map tiles. Its health or navigation APIs do not provide provider registration or provider-clearance evidence and must not be connected to IZA RIDE's `nav.getProviderClearance` adapter. The actual provider-network service binding remains unverified; see [NAV-PROVIDER-NETWORK-BINDING.md](./NAV-PROVIDER-NETWORK-BINDING.md). Until the authoritative provider-network interface is identified and bound, provider access remains fail-closed and the live pilot remains blocked.
