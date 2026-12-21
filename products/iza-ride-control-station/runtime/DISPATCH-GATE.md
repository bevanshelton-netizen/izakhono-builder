# IZA RIDE — Live NAV dispatch eligibility gate

## Required dispatch sequence

Every proposed assignment must call `createNavDispatchGate(...).check({ entity_id, provider_id })` immediately before an offer is created or sent.

The adapter:
- sends a fresh authenticated POST to `/v1/providers/{provider_id}/eligibility`;
- uses the dedicated `dispatch` HMAC role and a unique nonce;
- sends `Cache-Control: no-store` semantics and has no local eligibility cache;
- accepts only HTTP success plus `eligible=true`, `decision=ELIGIBLE`, `provider_status=ACTIVE`, and an empty reasons list;
- holds dispatch on timeout, network error, non-2xx response, malformed or incomplete result, stale/held provider, pending scan, missing review or any other non-eligible result.

Do not treat an old eligibility response, provider portal state, local cache, caller-supplied boolean, or driver app status as authorization. If NAV is unavailable, do not dispatch.

## Relationship to NAV provider registry

NAV recomputes eligibility from the provider's current provider/driver/vehicle reviews, evidence scan states, review expiries, service-category checks and provider status. The adapter calls NAV for every assignment attempt. It does not activate providers; only the separate reviewer-controlled activation route can do that.

## Integration boundary

The gate is composed with the private Control Station assignment verifier in `nav-dispatch-composition.mjs`. NAV provider eligibility and driver/vehicle assignment are distinct authorities with distinct base URLs and distinct dispatch HMAC secrets. The composed orchestrator invokes both fresh checks before the injected durable offer writer. NAV routing for the driver radio is a separate read-only client in `products/iza-ride-radio/nav-route-client.mjs`; it does not authorize dispatch.

This is source-level integration only. The NAV owned stack is not deployed/reachable from a live IZA RIDE runtime, runtime secrets are not provisioned, the authenticated active-trip/session adapter is not connected to the radio, and the durable offer writer is not connected. No live trip assignment is enabled. Connectivity, secrets, rate limits, resilience tests, deployment and end-to-end verification remain release gates.

Source: `nav-dispatch-gate.mjs`; tests: `test_nav_dispatch_gate.mjs`.
