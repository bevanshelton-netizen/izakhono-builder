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

The gate is a server-side library. The dispatch orchestration service must invoke it before creating an assignment and must not offer a bypass path. It is not yet wired into a live dispatch engine; no live trip assignment is enabled. Dispatch service credentials, NAV private endpoint connectivity, rate limits, timeouts, resilience tests and production deployment remain release gates.

Source: `nav-dispatch-gate.mjs`; tests: `test_nav_dispatch_gate.mjs`.
