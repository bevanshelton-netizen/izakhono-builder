# Business Studio → Venture Factory Bridge

This server-side adapter connects an approved Business Studio blueprint to the existing IZAKHONO Venture Factory API.

## Flow

1. The authenticated customer session calls `createBusinessStudioVenturePlan`.
2. The adapter forwards the bearer token only to Venture Factory's existing `POST /api/plan` endpoint.
3. It returns a non-secret plan receipt. It does not persist the bearer token.
4. Builder promotion is a separate owner-only call to `POST /api/plans/:id/build`, using the Venture Factory owner key from a trusted server secret store.
5. Promotion returns a validated Builder project; it does not claim public deployment.

## Runtime configuration

The hosting server must supply `VENTURE_FACTORY_URL` and the authenticated session token at request time. The owner-only promotion route additionally reads `VENTURE_FACTORY_OWNER_KEY` server-side. Neither secret may be placed in browser code, blueprints, job records, logs or client responses.

## Important boundaries

- Venture Factory customer mode, IZAKHONO ID, ACCESS entitlement and payment configuration must already be enabled and healthy.
- A customer without an active entitlement receives the existing 402/checkout-required response.
- Promotion is not exposed to ordinary customer sessions.
- This adapter does not call WebStart's publisher and does not publish a website.
- Public-live remains false until the separate deployment and verification gates pass.
- No endpoint URL is assumed to be deployed; the integration host must configure and health-check the actual Venture Factory origin.

## Tests

Run with Node's built-in test runner:

`node --test products/izakhono-business-studio/venture-factory-bridge.test.mjs`
