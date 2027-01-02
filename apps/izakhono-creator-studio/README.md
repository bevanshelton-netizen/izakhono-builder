# IZAKHONO Creator Studio

## Current capability

This application produces template-based campaign drafts. It does not currently connect an AI model, save durable campaigns, publish content, process payments, or provide analytics. The user interface must describe generated results as drafts, not executed instructions.

## Identity boundary

- Sign-in reuses the existing IZAKHONO ONE Supabase email OTP flow and the deployed `izakhono-one-api` `owner_session` action.
- The browser requests OTP with `create_user: false`; this does not create new owner accounts.
- The server sends the user's bearer access token to the existing owner-session authority on every session validation and every campaign-generation request.
- The authority checks verified email, existing account link, active account status and owner-email match. First-time account linking is allowed only through the existing owner credential and atomic rotation procedure.
- The browser stores the access/refresh session in tab-scoped `sessionStorage`. The legacy owner claim is sent only to the protected session endpoint and is not persisted.
- No service-role key or Supabase secret is required in Creator Studio. The publishable key is public configuration, not a secret.

## Run and test

Node.js 22 or later is required.

```sh
npm test
npm start
```

The standalone Node runtime listens on port 3000 by default. The Supabase URL and publishable key can be overridden with `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.

## Operational security limits

- Application-level owner authentication is enforced by both the standalone Node routes and the nested Vercel-style API handlers.
- Request bodies are bounded, JSON content types are required, and private API responses are marked no-store.
- The app code does not implement a shared/distributed rate limiter. The connected Vercel firewall configuration could not be inspected because the integration denied access; edge-level rate limiting is therefore unverified, not confirmed absent. Do not expose the application publicly until effective rate/abuse controls and cross-origin/session-expiry tests are independently reviewed.
- The auth tests use a stubbed owner-session response. They do not prove the live Supabase function, live account-link database, or production RLS behaviour.

## Deployment boundaries

The current Vercel project was observed building from the Builder repository root, not this application directory. This app's Vercel-style `api/` routes are therefore not verified as deployed. Do not change the Vercel project root, remove deployment SSO protection, attach a public domain, or deploy this runtime without separate owner acceptance and a route-level security review.

The standalone Docker build context is this directory. The Dockerfile copies the app directory and starts the hardened Node server. Do not expose it publicly until independent security review, runtime configuration checks, abuse controls, and owner acceptance are complete.

No publishing, external actions, payment operations, or customer-data changes are performed by this prototype.

### Supabase authority verification snapshot — 2026-12-28

Read-only inspection confirmed the existing IZAKHONO WebStart Supabase project is `ACTIVE_HEALTHY`. Its `izakhono-one-api` Edge Function is `ACTIVE`, version 40, and contains the `owner_session` action. The project's modern publishable key used by the existing IZAKHONO ONE browser configuration is enabled.

The function's gateway setting is `verify_jwt=false`; therefore Creator Studio must not rely on gateway JWT verification. The owner-session action explicitly calls the shared owner resolver, which validates the bearer token against Supabase Auth, requires a confirmed email, resolves the existing account link, and checks active account status and email match. Creator Studio forwards the user bearer token to that action on every protected operation and trusts only its successful, sanitized owner response.

This is source/configuration verification, not a live OTP delivery or authenticated account test. No OTP was sent, no user session was created, and no Supabase function or project setting was changed.

### Edge firewall verification limit — 2026-12-28

A read-only request for the active Vercel firewall configuration was denied by the connected Vercel integration (404/not-found response with an explicit access/re-authentication diagnostic). This does not establish that no firewall configuration exists. Do not change or assume the firewall state. Before any public exposure, obtain an authorised firewall configuration review and confirm effective rate limiting for both OTP requests and Creator Studio API routes.
