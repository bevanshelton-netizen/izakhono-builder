# IZAKHONO ONE owner-auth diagnostic checkpoint — 2026-12-26

## Verified source
- Supabase project: yfawrenhudjomhnglfhq (ACTIVE_HEALTHY)
- Edge function: izakhono-one-api v39 (ACTIVE)
- Edge function: izakhono-one-hub v31 (ACTIVE)

## Findings
- `command_overview` calls `owner("", req)`, which resolves a bearer JWT through the shared owner resolver.
- The owner resolver verifies the JWT against Supabase Auth, requires a confirmed email, checks the `iz_core_vf_one_links` account link, and if absent requires a legacy owner credential whose owner email matches before calling the recovery RPC. No bypass was found.
- The shared owner resolver emits specific internal error codes such as `owner_authentication_required`, `owner_email_verification_required`, `owner_account_link_requires_existing_owner_credential`, `owner_credential_email_mismatch`, `owner_account_recovery_failed`, and `owner_account_inactive`.
- The API's top-level catch currently returns HTTP 400 for every thrown error, including authentication, authorization, database, and internal failures. This is a confirmed error-classification defect and can make an owner-auth or backend failure appear as a generic 400.
- Catch logging currently records request ID, method, action, and a generic error class; it does not preserve a safe machine-readable error code. Existing request logs were not sufficient to identify a particular failed owner session. Therefore the original request's exact cause remains unproven.
- `command_overview` maps a failed service overview to 503, but failures thrown earlier by owner resolution fall through the generic 400 catch.
- No credentials, owner links, RPC grants, or production function code were changed.

## Exact next actions
1. Create a reviewed source change for the API's error mapper: malformed/unsupported input 400; missing/invalid authentication 401; owner-link/claim precondition 409; authorization 403; internal/database failures 5xx. Preserve generic user-safe messages and log only allowlisted error codes plus request ID/action; never log tokens, JWTs, emails or raw database payloads.
2. Add tests for each mapping and request-ID correlation.
3. Identify the exact API source-of-truth repository and deployment pipeline before editing; do not hot-edit or deploy the live Edge Function.
4. Reproduce the owner session only through the user's secure sign-in/claim journey. Do not fabricate a token or bypass the legacy-owner credential check.
