# Business Studio → Venture Factory Edge Bridge

## Runtime contract

The Supabase Edge Function `business-studio-venture-bridge` is a thin server-side proxy for the existing Venture Factory `POST /api/plan` endpoint. It accepts a Business Studio blueprint and the customer's IZAKHONO ID bearer session, then forwards that session only in the upstream Authorization header.

The Venture Factory service remains responsible for introspecting the IZAKHONO ID session and checking the IZAKHONO ACCESS entitlement. A missing/invalid session or inactive entitlement must be rejected upstream. The edge function does not substitute Supabase Auth for IZAKHONO ID.

## Required server configuration

- `VENTURE_FACTORY_ORIGIN`: HTTPS origin of the verified Venture Factory service. No path, credentials, query or fragment.
- `BUSINESS_STUDIO_ALLOWED_ORIGINS`: comma-separated exact HTTPS origins allowed to call the function.

If either configuration is absent or the browser origin is not allowlisted, the endpoint fails closed. The origin must be independently verified using the Venture Factory `GET /healthz` response before configuration. Do not infer it from a DNS name or repository reference.

Deploy with Supabase gateway JWT verification disabled only because the endpoint forwards a proprietary IZAKHONO ID session, not a Supabase Auth JWT. The handler requires a bearer token and the upstream Venture Factory API performs the actual ID-session and ACCESS entitlement checks. Do not remove those upstream checks.

## Security boundaries

- Customer bearer tokens are request-scoped and never persisted, logged, or returned.
- The owner key is not accepted by this endpoint and must never be exposed to the browser.
- Owner-only plan promotion remains a separate trusted server action.
- Redirects are rejected by the shared bridge adapter.
- CORS is restricted to exact configured Business Studio origins.
- Public publication remains false; WebStart publication is a separate customer-session action with its own payment, quality and renderer-verification gates.

## Deployment gate

The edge function is not ready for customer use until the Venture Factory origin and Business Studio origin have been verified, configured as server-side environment values, and a real authenticated subscriber request has passed an end-to-end test. No customer data or production publishing is created by the bridge CI tests.
