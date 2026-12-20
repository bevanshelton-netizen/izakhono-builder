# IZAKHONO-Owned Infrastructure Health Review — 2026-12-20

Read-only inventory and security review using the connected Supabase account. No database, authentication, function, billing, DNS, payment or project setting was changed.

## Project inventory

| Supabase project | Project reference | Observed status | Action |
|---|---|---|---|
| IZAKHONO WebStart | yfawrenhudjomhnglfhq | ACTIVE_HEALTHY | Read-only health/security review only |
| I-CONNECT | qczsgkuqfehrrqebnrbi | ACTIVE_HEALTHY | Read-only health/security review only |
| FAISReady | bsbmychzqipurpqxheuv | INACTIVE | Not restored; owner/cost approval required |
| Edu-Build Institute 360 | tzjnhmrvqbisiegpgxcg | INACTIVE | Not restored; owner/cost approval required |

The active project states mean the Supabase control plane reports ACTIVE_HEALTHY; they do not prove every application route, edge function or payment flow is healthy.

## WebStart security and performance findings

The Supabase linter returned seven warning findings across completed security, performance and health checks:

| Finding | Affected count |
|---|---:|
| Public/anon can execute SECURITY DEFINER functions | 8 functions |
| Signed-in users can execute SECURITY DEFINER functions | 56 functions |
| Leaked password protection disabled | 1 Auth setting |
| Auth/RLS initialization-plan performance | 227 policies |
| Duplicate indexes | 20 |
| Extensions in public schema | 2 |
| Multiple permissive RLS policies | 13 |

The eight anon-executable SECURITY DEFINER functions include:
- claim_business_of_music_download(p_ref text)
- consume_business_of_music_download(p_token text)
- issue_business_of_music_download(p_ref text)
- provisioner_owner_control(p_access_token text, p_action text, p_job_id uuid, p_limit integer)
- commerce_create_order(...)
- doxa_submit_pilot_lead(...)
- iz_connect_submit_lead(...)
- submit_faisready_merch_order(...)

Read-only PostgreSQL privilege inspection confirmed the listed functions are SECURITY DEFINER and currently grant EXECUTE to anon and authenticated roles. Their configured search paths are pinned, but function bodies, call paths, token entropy/rotation and intended public contracts were not fully audited in this pass. Therefore this is a security review queue, not a conclusion that each function is exploitable or should be revoked. In particular, Business of Music download fulfilment may intentionally need a public claim/consume journey after verified payment; preserve that contract while checking token binding, one-time use, expiry and paid-order validation. The Provisioner owner-control RPC warrants priority review because it is callable by anon and accepts an access-token argument.

No function permissions, RLS policies, indexes, extensions or Auth settings were changed.

## I-CONNECT security and performance findings

The linter returned two warning findings across completed security, performance and health checks:

| Finding | Affected count |
|---|---:|
| Signed-in users can execute SECURITY DEFINER functions | 10 functions |
| Duplicate indexes | 7 |

The ten signed-in SECURITY DEFINER functions and seven duplicate-index findings need function-by-function contract review and query-plan confirmation before any migration is prepared. No database changes were made.

## Payment-gateway policy observation

The WebStart project lists active deployed Edge Functions including:
- webstart-ikhokha-webhook
- webstart-payment-result
- izakhono-ikhokha-checkout
- izakhono-gateway-event

The I-CONNECT project lists active deployed Edge Functions including izakhono-pay-ikhokha-webhook and izakhono-pay-ikhokha-payment-link. It also lists Stripe-named functions, but source inspection confirms both are retired stubs that return HTTP 410 with provider_disabled, allowed_provider=ikhokha and money_movement=false. They are not active Stripe payment integrations. No PayFast or Paystack activation was performed.

The I-CONNECT iKhokha payment-link function requires both IKHOKHA_LIVE_CHECKOUT_ENABLED=true and a database activation row with live_enabled=true and gate_decision=GO. A read-only query returned live_enabled=false and gate_decision=NO_GO. The live payment gate is therefore closed. The function also restricts the provider to iKhokha and the currency to ZAR. No activation or payment attempt was made.

## APP FABRIC external bridge evidence

Commit-scoped GitHub Actions logs for FAISReady PRs show:
- PR #990, external bridge probe run 29: endpoint response evaluated to false against the expected bridge contract.
- PR #992, external bridge probe run 115: HTTP 503 from the bridge endpoint.
- PR #993, external bridge probe run 38: endpoint response evaluated to false against the expected bridge contract.

The expected contract checks ok=true, fabric_bridge=true, mode=hybrid-external-resilience, payment_confirmation=false and public_platform_count >= 25. The logs do not establish which individual field failed for runs 29 and 38. These are historical commit-specific CI results, not a fresh live probe on 2026-12-20. Do not represent APP FABRIC external bridge as healthy until a current, authorised read-only probe satisfies the contract.

## Next safe engineering work

1. Review SECURITY DEFINER function source and caller paths, beginning with provisioner_owner_control and the Business of Music download functions. Preserve public fulfilment only where the token/order checks prove it safe.
2. Build a reviewed migration proposal on a non-production branch for least-privilege EXECUTE grants; do not apply it to WebStart production from this review.
3. Audit I-CONNECT Stripe function references and remove them from approved payment routing; keep iKhokha as the only payment gateway policy.
4. Restore FAISReady and Edu-Build only after owner approval of exact recurring costs and a project-specific readiness plan.
5. Re-run APP FABRIC bridge health verification only through an approved read-only path; no retries that trigger payments or mutate state.

## Boundaries

- NODE01 remains software-defined; no physical-device or disconnected-host runtime dependency is introduced.
- Each project retains its own database, edge functions, brand and deployment path.
- Ubuntu Folk remains independent and outside IZAKHONO.
- No production migration, permission change, Auth setting change, function deployment, payment activation, project restore, paid infrastructure or customer communication occurred.
