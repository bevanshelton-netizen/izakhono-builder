# IZA RIDE — Radio-first driver experience (v1 foundation)

**Status:** SOURCE BUILT / DEVICE AND BACKEND INTEGRATION PENDING  
**Principle:** No extra hardware. Driver smartphone is optional.

## What this delivers
- A lightweight, installable web experience designed for compatible in-dash browsers and radio/infotainment displays.
- Large glanceable trip controls, voice prompts, route guidance hand-off, passenger PIN verification UI, and a prominent SOS request control.
- A phone-free driver workflow when the vehicle's own connectivity and compatible browser are available.
- NAV-first provider policy: all service providers must be registered and approved in IZAKHONO NAV before activation.
- Explicit capability detection and honest fallback states. No fabricated GPS, dispatch, emergency response, or passenger verification.

## Important compatibility boundary
This is the radio-first web client and integration contract, not a certified Android Auto or Apple CarPlay application. CarPlay and Android Auto require their respective approved native app categories, templates, review and distribution. An ordinary webpage cannot silently become a certified dashboard app. The web client can run in compatible built-in browsers and be used as a development foundation for those approved integrations.

## Runtime requirements
A secure HTTPS endpoint, authenticated driver session, vehicle association, live dispatch API, NAV routing API, identity verification API, and an independently tested emergency escalation service. API contracts are documented in `INTEGRATION-CONTRACT.md`. The radio now includes a NAV route client for the owned `/v1/route` contract. It requires a runtime-injected `window.IZA_RIDE_CONFIG.navBaseUrl` and an active trip destination supplied by the future authenticated dispatch/session adapter via the `iza-ride:active-trip` event. GPS is read from the vehicle/browser only when the driver requests navigation. No endpoint is hardcoded and no external routing fallback is used. Until authenticated session, dispatch and device deployment are connected, the UI remains a demonstration shell and never claims a trip is dispatched or an SOS delivered.

## Safety
- Do not interact with the screen while moving; use voice controls and existing steering-wheel controls where the vehicle exposes supported integrations.
- SOS must be a real backend event with acknowledgement and escalation—not a phone dialer, share sheet, or visual animation.
- Never store passenger ID documents or biometric templates in this client.
- Do not expose passenger ID numbers or residential addresses to drivers.
- The vehicle radio's built-in microphone/speakers are used where the browser/OS permits; no new hardware is specified.

## Local preview
Serve this folder over HTTPS or localhost. Open `index.html`. The demo is deliberately labelled DEMO until authenticated services are connected.

## IZAKHONO NAV integration (source)
- Radio navigation requests routes from the configured IZAKHONO NAV `/v1/route` endpoint using the vehicle's current GPS position and the assigned trip destination.
- Route requests are uncached, validated and fail closed on missing GPS, invalid coordinates, unavailable NAV or incomplete route data.
- NAV URL is supplied by protected runtime configuration; do not place secrets in the browser. The route endpoint is a read-only public capability, while provider qualification remains a separate authenticated server-to-server integration.
- The active-trip browser event supplies navigation context only. It is not proof of driver eligibility, provider approval or dispatch authorization.
- `nav-route-client.test.mjs` validates coordinate ordering, route contract, unavailable NAV and invalid input. CI runs this suite.
