# IZA RIDE — Dispatch orchestration boundary

## Required order for every driver offer

The server-side `createDispatchOrchestrator` enforces this sequence:

1. Validate entity, provider, driver, vehicle, trip, category and idempotency identifiers.
2. Call the NAV dispatch gate immediately before offer creation. NAV receives the requested service category and must confirm that the provider is ACTIVE and currently eligible for that exact category.
3. Call an authoritative driver/vehicle assignment verifier. It must confirm the exact entity, provider, driver, vehicle and service category, with an ACTIVE assignment, a verification timestamp no older than 60 seconds and a future expiry.
4. Only then call the injected durable offer adapter. The original idempotency key is passed through so the real dispatch store can enforce uniqueness across retries.

If NAV or assignment verification is absent, unavailable, stale, mismatched or non-eligible, the offer adapter is never called.

## Assignment authority is a separate control

The current provider registry verifies provider, driver and vehicle records and review outcomes, but does not yet persist a first-class driver-to-vehicle assignment relationship. Therefore the orchestrator requires a separate authoritative `verifyAssignment` adapter. A browser, driver radio, provider portal or caller-supplied `verified=true` flag is not an acceptable authority.

The assignment service must eventually be an entity-scoped NAV record with reviewer-controlled activation, expiry, suspension, audit and a dedicated authenticated read API. Until that exists and is tested, no real driver offer can be created through this adapter.

## Service-category scope

NAV now receives the requested category with every dispatch eligibility check. The registry rejects unsupported categories and returns SAFE_HOLD if the provider did not register that category. Category-specific vehicle review checks are applied to the requested service category. Activation without a requested category continues to validate all declared offerings.

## Integration boundary

This is a server-side orchestration library with injected dependencies. It is not a running dispatch service. The injected durable offer adapter must enforce idempotency and must not expose a bypass path. No customer offer, trip assignment or driver notification is sent by this source-only implementation.

Tests cover call ordering, NAV outage, provider/category rejection, assignment mismatch, stale/expired assignment, forged authorization receipt and the no-offer-on-failure guarantee.
