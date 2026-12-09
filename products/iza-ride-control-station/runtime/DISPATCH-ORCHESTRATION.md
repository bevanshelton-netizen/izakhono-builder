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


## NAV assignment registry — now implemented in source

The private NAV registry now persists first-class driver/vehicle assignments:
- Registry principal submits an assignment for a provider-owned driver and vehicle and a registered service category.
- New assignments enter PENDING_REVIEW; they are not dispatchable.
- A separately authenticated reviewer may APPROVE or REJECT. Approval rechecks the provider's current category-specific eligibility and evidence before activation.
- Active assignments are unique per entity, driver/category and vehicle/category, preventing two active assignments for the same driver or vehicle within the same service category while allowing a vehicle/driver pair to be approved for additional categories.
- Reviewers can suspend an active assignment. Expiry is checked on every dispatch verification and expired assignments are marked EXPIRED.
- Assignment verification requires exact entity/provider/driver/vehicle/category match and rechecks current provider eligibility.
- All submission, review, suspension and expiry actions are written to NAV's append-only provider audit.

Authenticated routes:
- `POST /v1/assignments` — registry role, create PENDING_REVIEW assignment.
- `POST /v1/assignments/{assignment_id}/review` — reviewer role, APPROVE or REJECT.
- `POST /v1/assignments/{assignment_id}/suspend` — reviewer role, suspend active assignment.
- `POST /v1/assignments/verify` — dispatch role, exact-scope live verification.

`nav-assignment-verifier.mjs` is the signed, uncached client adapter for the verification route. `nav-dispatch-composition.mjs` now composes it with the provider eligibility gate and dispatch orchestrator. The final durable offer writer remains injected and is not yet connected to a live dispatch service.
