# IZAKHONO ONE API request-boundary hardening

## Scope

The deployed `izakhono-one-api` was rechecked at v39. Its version-controlled source is maintained at:

- `supabase/functions/izakhono-one-api/index.ts`
- `supabase/functions/izakhono-one-api/_shared/owner-auth.mjs`

The API now uses the repository-owned request parser and rate-limit helper.

## Deployed-source parity

A direct comparison with deployed Edge Function v39 found production-only additions not present on the repository default branch: the GOODLIFE private control room page and its `goodlife_dashboard` action, plus 192px/512px PNG PWA icons and related manifest/icon routes. These were restored into this PR branch from the inspected deployed source, and regression assertions now require those routes/assets to remain present. The command-centre HTML also received the deployed PWA metadata additions. This is a deliberate compatibility-preservation step; it does not deploy anything. A complete line-level comparison of live v39 `index.ts` against this branch now shows the deployed GOODLIFE/PWA features are present; remaining source differences are the intended request-boundary, rate-limit, error-response and server-key-header changes. The `_shared/owner-auth.mjs` change is the intentional verified-identity callback used to apply the owner-session rate limit.

## Supabase API-key compatibility

The internal REST adapter always sends the configured key in `apikey`. When the configured key is a legacy JWT-form `service_role` key, it also sends that same key in `Authorization: Bearer` so PostgREST selects the elevated role. New `sb_secret_` keys remain on `apikey` only; they are not JWTs and must not be treated as bearer tokens. This preserves both supported server-key formats during the transition.

## Request boundary

- Accept only `application/json` request bodies.
- Reject malformed or non-object JSON with HTTP 400.
- Reject unsupported media types with HTTP 415.
- Enforce a 1 MiB maximum using both an early `Content-Length` check and streamed byte counting. The stream limit remains effective when the header is absent or inaccurate.
- Do not call unbounded `req.json()` in the POST handler.
- Return stable, non-sensitive error codes and preserve request IDs.

## Persistent abuse controls

Rate limits use the existing server-only `public.vf_api_rate` table through the new forward-only migration `20261222120000_one_api_rate_limit.sql`.

The database action identifiers are namespaced as `one_owner_session`, `one_owner_api`, `one_setup`, and `one_adopt` so maintenance cleanup cannot collide with another IZAKHONO service using the shared table. The Edge Function derives a keyed HMAC-SHA-256 bucket from the relevant principal. Raw owner IDs, email addresses and tokens are not stored in the rate table. The database function serializes each bucket/action with a transaction-scoped advisory lock and counts and records requests atomically. A separate service-role-only maintenance function prunes expired records; cleanup is intentionally kept out of the request path.

| Action | Limit |
| --- | ---: |
| Verified owner-session and first-link proof/recovery | 5 per 15 minutes per verified Auth user |
| Other owner-protected API actions | 120 per minute per owner principal |
| Public account setup | 3 per 24 hours per normalized email |
| Legacy owner-token adoption | 5 per 15 minutes per keyed token bucket |
| NODE owner-session/control authentication | Uses the owner API limit |

A rejected request receives HTTP 429 and a `Retry-After` header. If the rate-limit RPC is unavailable, protected actions fail closed with HTTP 503 rather than silently bypassing the control.

These are per-principal controls, not a claim that trusted client-IP throttling is configured. Gateway/WAF IP controls remain a separate verification item.

## Tests

- `test-request-boundary.mjs`: content type, malformed JSON, JSON object shape, invalid/oversized Content-Length, streamed over-limit body and missing body.
- `test-rate-limit.mjs`: action policies, hashed bucket input, 429 and fail-closed behavior.
- `test-owner-api-hardening.mjs`: route wiring, no direct `req.json()`, owner-session and NODE control rate-limit enforcement.
- `supabase/tests/one_api_rate_limit.test.sql`: function ACL, atomic allow/deny behavior, separate maintenance-function ACL and expired-bucket cleanup.
- Isolated database CI assembles a schema-contract fixture plus the actual forward-only migrations. It is not a replay of the full canonical production migration history.

## Release gate

Apply the database migration and schedule `vf_prune_api_rate_limits()` through the approved IZAKHONO maintenance scheduler before deploying the updated Edge Function through the verified repository release path. Do not hotfix from a copied production bundle. This PR does not deploy the migration or function to production and does not change customer or account data. The existing production migration-history/source reconciliation gate remains in force.
