# IZA RIDE — Dispatch orchestration boundary

## Required order for every driver offer

The server-side `createDispatchOrchestrator` enforces this sequence. NAV provider eligibility and the private Control Station assignment registry are separate authorities with separate base URLs:

1. Validate entity, provider, driver, vehicle, trip, category and idempotency identifiers.
2. Call the NAV dispatch gate immediately before offer creation. NAV receives the requested service category and must confirm that the provider is ACTIVE and currently eligible for that exact category.
3. Call an authoritative driver/vehicle assignment verifier. It must confirm the exact entity, provider, driver, vehicle and service category, with an ACTIVE assignment, a verification timestamp no older than 60 seconds and a future expiry.
4. Only then call the injected durable offer adapter. The original idempotency key is passed through so the real dispatch store can enforce uniqueness across retries.

If NAV or assignment verification is absent, unavailable, stale, mismatched or non-eligible, the offer adapter is never called.

## Assignment authority is a separate control

The private Control Station registry now persists first-class, entity-scoped driver-to-vehicle assignments with reviewer-controlled activation, expiry, suspension and append-only audit. The orchestrator requires the authenticated `verifyAssignment` adapter; a browser, driver radio, provider portal or caller-supplied `verified=true` flag is never an acceptable authority. This is implemented and source-tested, but the private runtime is not yet deployed or reachable, so no real driver offer can be created through this adapter today.

## Service-category scope

The configured NAV eligibility service receives the requested category with every dispatch eligibility check. The registry rejects unsupported categories and returns SAFE_HOLD if the provider did not register that category. Category-specific vehicle review checks are applied to the requested service category. Activation without a requested category continues to validate all declared offerings.

## Integration boundary

This is a server-side orchestration library with injected dependencies. It is not a running dispatch service. The injected durable offer adapter must enforce idempotency and must not expose a bypass path. No customer offer, trip assignment or driver notification is sent by this source-only implementation.

Tests cover call ordering, NAV outage, provider/category rejection, assignment mismatch, stale/expired assignment, forged authorization receipt and the no-offer-on-failure guarantee.


## Registry ownership and actual runtime boundary

The provider registry and first-class driver/vehicle assignment tables are implemented in `runtime/provider_registry.py` and exposed by the authenticated `runtime/server.py` private Control Station runtime. They are not endpoints in the public map/navigation HTTP engine under `products/izakhono-nav/engine/server.js`. The NAV provider and vehicle-inspection pages are browser previews only and do not submit records.

Accordingly, ``createNavBackedDispatchOrchestrator({ navBaseUrl, registryBaseUrl, ... })` uses `navBaseUrl` only for provider/category eligibility and `registryBaseUrl` only for authenticated driver/vehicle assignment verification on the private Control Station runtime (or an approved private reverse-proxy route). Do not reuse either URL for the other service, point the registry URL at the public NAV map engine, or call the registry from a browser. The runtime currently defaults to loopback `127.0.0.1:9987`; no private network route, TLS termination, production credentials or remote runtime connectivity has been configured or verified. Until that private route exists, this is a tested source-level composition, not a reachable live NAV authorization service.

## Private registry assignment lifecycle — implemented in source

The private Control Station registry now persists first-class driver/vehicle assignments:
- Registry principal submits an assignment for a provider-owned driver and vehicle and a registered service category.
- New assignments enter PENDING_REVIEW; they are not dispatchable.
- A separately authenticated reviewer may APPROVE or REJECT. Approval rechecks the provider's current category-specific eligibility and evidence before activation.
- Active assignments are unique per entity, driver/category and vehicle/category, preventing two active assignments for the same driver or vehicle within the same service category while allowing a vehicle/driver pair to be approved for additional categories.
- Reviewers can suspend an active assignment. Expiry is checked on every dispatch verification and expired assignments are marked EXPIRED.
- Assignment verification requires exact entity/provider/driver/vehicle/category match and rechecks current provider eligibility.
- All submission, review, suspension and expiry actions are written to the private registry's append-only provider audit.

Authenticated routes:
- `POST /v1/assignments` — registry role, create PENDING_REVIEW assignment.
- `POST /v1/assignments/{assignment_id}/review` — reviewer role, APPROVE or REJECT.
- `POST /v1/assignments/{assignment_id}/suspend` — reviewer role, suspend active assignment.
- `POST /v1/assignments/verify` — dispatch role, exact-scope live verification.

`nav-assignment-verifier.mjs` is the signed, uncached client adapter for the private Control Station verification route. `nav-dispatch-composition.mjs` now composes it with the provider eligibility gate and dispatch orchestrator. The final durable offer writer remains injected and is not yet connected to a live dispatch service.

## NAV provider API and routing integration status

NAV routing and NAV provider qualification are separate NAV-owned capabilities:
- The NAV engine exposes read-only health/runtime, search, route and tile APIs.
- The NAV provider API is a separate authenticated service behind the NAV edge at `/v1/providers/*`; it owns provider registration, evidence metadata, scan outcomes, reviewer decisions, category activation/suspension and fresh dispatch-time eligibility.
- IZA RIDE's radio client now has a route adapter for the NAV engine's `GET /v1/route` contract. It requires a protected runtime-supplied NAV base URL and an assigned trip destination from the authenticated dispatch/session adapter. The browser event carries navigation context only and is never an authorization decision.
- IZA RIDE's dispatch composition calls the NAV provider API and the private Control Station assignment verifier as two separate authorities before invoking an injected durable offer writer.

The NAV provider API is source-implemented and has CI coverage; it is not deployed or proven reachable from the IZA RIDE runtime. The radio route adapter is source-implemented and separately tested; its NAV base URL and authenticated active-trip provider are not configured in a live radio deployment. The final durable offer writer remains unconnected.

Never substitute the Control Station assignment registry for NAV approval, reuse NAV provider secrets for the Control Station registry, or expose either signing secret to browser code. No driver offer may be written unless both live checks pass and an idempotent durable offer writer is connected.

## NAV-owned provider API implementation update

A dedicated NAV-owned qualification service now exists under `products/izakhono-nav/provider-api/`, separate from the private IZA RIDE Control Station registry. The NAV owned-stack composition adds `nav-provider-api` with a dedicated SQLite-WAL volume and keeps it on the private NAV backplane. Caddy routes `/v1/providers/*` to this service; the map/routing engine remains separate.

The service implements authenticated provider registration, evidence metadata registration, scanner-role CLEAN/INFECTED/ERROR outcomes, reviewer approval/rejection, reviewer activation/suspension, expiry-aware evidence checks, append-only application audit events, replay-protected role-specific HMAC requests and uncached dispatch-time eligibility for the six IZA RIDE categories. The eligibility path and request/response contract match `nav-dispatch-gate.mjs`. The service does not accept or store document bytes; evidence vault and production malware scanner remain separate integrations.

The NAV provider portal and vehicle inspection pages remain browser previews; they are not yet connected to these APIs. The service is source-implemented and has dedicated unit/CI coverage, but must not be called live or production verified until CI passes, role secrets are securely provisioned, the owned NAV stack is deployed, persistent-volume backup/restore is tested, and a signed end-to-end dispatch eligibility request succeeds against the real NAV endpoint.

The private `runtime/provider_registry.py` remains the IZA RIDE Control Station's internal driver/vehicle assignment authority. It is **not** NAV's provider approval authority. Keep `navBaseUrl` and `registryBaseUrl` separate. No driver offer may be written until both NAV provider eligibility and Control Station assignment verification are live and verified, and a durable offer writer is connected.
