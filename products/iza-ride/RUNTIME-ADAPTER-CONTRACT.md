# IZA RIDE — IZAKHONO runtime adapter contract

This contract is the boundary between the IZA RIDE HTTP application and IZAKHONO-owned services. The production HOST/NODE bootstrap must inject adapters implementing the methods below. No external hosting, identity, maps, messaging or payment provider is assumed.

## Security context — FORTRESS

`authenticate(request)` returns a verified principal containing:
- `id`: stable FORTRESS subject identifier
- `tenantId`: canonical tenant UUID (must pass UUID validation) and `role`: trusted server role string
- `role`: trusted server role
- `authenticated: true` and `verified: true`
- optional `correlationId`

`authorize({principal, action, resource, sensitive})` must return `{decision:"allow"}` only when the subject is permitted. Every other result denies. The adapter must not accept tenant or role claims from request body, query parameters or headers as authority.

`audit(event)` durably records the event. The HTTP/database boundary independently sets `app.tenant_id` and `app.actor_subject` transaction-locally from the authenticated principal before tenant queries.

## NAV and identity

`nav.getProviderClearance({tenantId, providerId})` returns `status`, `agreementStatus`, `permissions`, `validUntil` and `lastCheckedAt`. Provider identifiers are resolved from the stored driver/fleet profile, never from a client-submitted provider ID. Clearance must be current, signed, verified and include `iza_ride`.

`identity.getPassengerIdentity({tenantId, subjectId})` returns a current verification status. Private identity evidence remains inside NAV/identity-controlled storage; IZA RIDE receives only status and evidence references needed for authorization.

## PostgreSQL

`database.ping()` returns `{healthy:true,evidenceRef}` only after a real health check.

`database.transaction(callback)` supplies a transaction object with `query(sql, params)`. The callback must run on one connection with BEGIN/COMMIT/ROLLBACK semantics. IZA RIDE sets transaction-local `app.tenant_id` and `app.actor_subject` before queries. The application role must be non-superuser and must not have `BYPASSRLS`. It must not be possible to switch tenant context from client input.

## Routing and fares

- `routing.resolvePlace({tenantId, query})` resolves a passenger-entered address to validated latitude/longitude.
- `routing.getRoute({tenantId, pickup, dropoff})` returns finite `distanceKm`, `durationMinutes`, and `serviceable`; `serviceable:false` rejects the quote.

`configuration.getFarePolicy({tenantId, service, rideType, seatsRequired})` returns an enabled, versioned fare policy in ZAR minor units. Fare configuration controls base, distance, duration, minimum, booking fee and surge values. The application does not hard-code the proposed commission or passenger fee.

`configuration.getDispatchPolicy({tenantId, service})` returns `maxDistanceKm`, `offerTtlSeconds` and `maxCandidates`.

`configuration.getPaymentPolicy({tenantId, provider:"ikhokha"})` returns `enabled` and an explicit `checkoutHosts` allowlist. Checkout URLs outside that list are rejected.

## Payments — IZAKHONO Pay / iKhokha

`payments.createIntent({tenantId, tripId, externalTransactionId, amountMinor, currency, idempotencyKey})` returns `{status:"pending", providerPaymentId, checkoutUrl}`. The provider must treat the stable external transaction ID/idempotency key as a duplicate-protection key. Credentials remain server-side.

`payments.verifyWebhook({request})` verifies the original raw request bytes and signature before returning a normalized event with `verified:true`, `tenantId`, `eventId`, `externalTransactionId`, `providerPaymentId`, `status`, `amountMinor` and `currency:"ZAR"`. The API revalidates the event against the stored payment and applies it idempotently. It never trusts a browser payment-success message.

## Safety and notifications

`safety.createIncident({tenantId, incidentId, tripId, reporterSubject, severity, category, actionId, idempotencyKey})` must deduplicate by the stable incident ID.

`safety.notifyOnCall({tenantId, incidentId, priority, idempotencyKey})` must deduplicate repeated escalation attempts and report its actual acknowledgement state. An accepted API call is not proof that a human responder is staffed or has acknowledged.

`notifications.send({tenantId, recipientType, recipientId, event, resourceId, expiresAt})` sends dispatch offers without exposing identity evidence.

## Fail-closed requirements

Missing methods, invalid data, stale NAV status, denied FORTRESS decisions, unavailable routing, disabled pricing/payment policy, unknown checkout hosts, failed signature verification or database errors must reject the relevant action. Adapter presence is only `configured_unverified`; it does not establish deployment, production readiness, legal authorization or live service.


## Owned PostgreSQL adapter

The product includes `src/postgres-adapter.mjs`. The HOST/NODE bootstrap injects its PostgreSQL Pool implementation and the secret-backed private connection string. The adapter checks that the connected role is neither superuser nor `BYPASSRLS`, uses bounded statement/idle-transaction timeouts, and guarantees COMMIT/ROLLBACK and connection release. It does not create a new database or use an external managed database.


The database ping must prove the application role is non-superuser, has no `BYPASSRLS`, and sees the complete ordered migration chain 0001–0006. An incomplete schema or unsafe role is a startup blocker.


The least-privilege database role bootstrap is in ops/create-app-role.sql. It grants only the table operations used by the API, with append-only event, ledger, location and audit tables restricted to SELECT/INSERT. It deliberately creates a NOSUPERUSER NOBYPASSRLS role and embeds no password. Follow ops/README.md to apply it and configure authentication through the IZAKHONO secret store.
