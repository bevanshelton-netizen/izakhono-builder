# IZA RIDE Radio — backend integration contract

All endpoints below are proposed interface contracts, not claims that corresponding services already exist. Connect only after locating and verifying the owned IZAKHONO/NAV APIs. Keep external providers replaceable.

## Session and vehicle
- Authenticated driver session; short-lived tokens, secure refresh, logout/revocation.
- Vehicle assignment and vehicle eligibility checked server-side.
- Do not use a personal smartphone identifier as a mandatory driver identity factor.
- Radio/browser client is a presentation surface, never the authority for permissions.

## Dispatch
- Receive trip offers through authenticated server push or short polling fallback.
- Offer payload: opaque trip ID, pickup label, destination label only when policy permits, passenger display name/photo only where lawful and needed, expiry, and server-issued verification challenge.
- Accept/decline is idempotent and server-authoritative.
- Dispatch must not start until server confirms driver/vehicle eligibility.

## NAV
- Route request passes trip ID and necessary coordinates to the approved NAV engine.
- Navigation is voice-first; map rendering is secondary.
- NAV provider registry is mandatory for every contracted service provider. A provider with missing, expired, suspended or unapproved NAV status cannot be selected for production dispatch.
- Do not send passenger identity documents, biometrics or unnecessary trip history to map providers.
- Follow NAV's own API/authentication contract; do not invent a route URL or bypass NAV.

## Passenger identity
- Driver receives only a minimal verification result and a trip-specific one-time PIN challenge.
- The passenger enters/shows the PIN; server validates it. Never use a static PIN.
- No ID number, document image, biometric template or home address is returned to the radio client.

## Emergency escalation
- Dedicated authenticated endpoint creates an SOS incident with trip/vehicle/session IDs and location if available.
- Server responds with incident ID and explicit acknowledged/escalating/failed state.
- Require retry-safe event IDs, audit trail, escalation policy, responder acknowledgement and tested backup connectivity.
- If GPS/network is unavailable, state that the alert could not be confirmed and show the approved vehicle-specific fallback procedure. Never show “help is on the way” without responder acknowledgement.
- A local voice phrase can trigger the request only when supported and tested; browser speech recognition is not guaranteed to work in every car.

## Device and radio capability
- Detect geolocation, speech synthesis, speech recognition and media capabilities at runtime.
- Do not assume Android Auto/CarPlay compatibility from a web browser.
- Keep controls large, simple and low-distraction. Avoid requiring screen interaction while moving.


## Implemented IZAKHONO NAV route contract
- Owned NAV routing endpoint: `GET {configured_NAV_base}/v1/route?start=lng,lat&end=lng,lat&profile=driving`.
- Supported profiles: driving, walking, cycling and truck. IZA RIDE radio uses driving.
- The NAV engine returns a route geometry, distance, duration and leg/step data. The radio validates the response and refuses to claim a route when NAV is unavailable or data is incomplete.
- The NAV base URL must be injected by the approved runtime as `window.IZA_RIDE_CONFIG.navBaseUrl`; do not hardcode a candidate public domain or place secrets in browser configuration.
- The authenticated dispatch/session adapter must supply the active trip destination to the radio as `iza-ride:active-trip` event data with `tripId` and `destination: { lat, lng, label? }`. This event is navigation context only; server-side NAV provider eligibility and driver/vehicle assignment checks remain mandatory and cannot be bypassed by browser state.
- The NAV origin allowlist must explicitly include the deployed IZA RIDE origin. Do not enable wildcard CORS.

## Provider qualification and dispatch authority
- Server-side dispatch calls the NAV-owned signed `POST /v1/providers/{provider_id}/eligibility` endpoint using the NAV dispatch HMAC key.
- It separately calls the private Control Station `POST /v1/assignments/verify` endpoint using a different registry dispatch HMAC key.
- Both checks must be fresh and pass before an idempotent durable offer writer may run. Neither secret is ever sent to the radio client.
- NAV routing is for route calculation only; route success is not provider approval or dispatch authorization.

