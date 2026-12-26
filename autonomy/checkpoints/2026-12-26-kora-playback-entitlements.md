# KORA Playback Entitlement Repair — 26 December 2026

## Verified production defect
Inspected the KORA production source at commit `97473dbb408a2b8433c9941fd221d7f593f9dd81`.
- `entitlementForProduction` mapped free, ad_supported, premium and pay_per_view to `vod`.
- The generic playback gateway treats `vod` as subscriber-only. This incorrectly blocks free/ad-supported VOD for users without a subscription.
- The OTT playback API did not query completed `purchases` for pay-per-view titles. An active subscription could satisfy the generic VOD gate without an individual PPV purchase.
- For a production episode, the gateway's generic URL selection could return the first active live-channel stream URL instead of a signed URL for the selected episode's `playback_id`.
- The separate watch-page journey already checks premium subscriptions and PPV completed purchases. The API route must enforce the same or stricter access contract.

## Implemented on isolated feature branch
Repository: `bevanshelton-netizen/Downloads`
Branch: `fix/kora-production-playback-entitlements`
Draft PR: https://github.com/bevanshelton-netizen/Downloads/pull/585
Head commit: `f6bb937021d0696e2e89804419bb456acbd2239a`
No merge or production promotion.

Changes:
- Added `kora-network/lib/ott/production-access-policy.mjs` and declaration file. Policy: free -> public; ad_supported -> public with ads required; premium -> active subscription; pay_per_view -> completed purchase; unknown -> deny.
- Updated `app/api/ott/playback/route.ts` to verify published production, check active subscription, check completed purchase for PPV, fail closed on verification errors, and verify a published episode belongs to the selected production.
- Playback route now uses the episode's `playback_id` and returns only a Cloudflare signed URL. It fails closed if private playback credentials cannot be issued.
- Added `accessAllowed` to the internal playback context only after the production access policy succeeds; this prevents the generic VOD subscription gate from incorrectly rejecting already-authorized free/ad-supported/PPV playback.
- Bounded this API route's signed playback token to five minutes (the shared helper caps maximum lifetime at two hours; existing callers retain the two-hour default).
- Added five focused Node tests and wired `npm run test:playback-access` into KORA CI.

## Verification
- Executed the five production access-policy tests with Node v22.16.0 in an isolated local test directory: 5 passed, 0 failed.
- GitHub combined status for PR head shows Vercel deployment checks failed due to the Vercel build-rate limit (including KORA Network); no Vercel acceptance deployment is available from this run.
- No GitHub Actions workflow run was returned for this head commit, so full KORA CI, TypeScript typecheck and Next.js build remain NOT VERIFIED.
- PR remains draft, unmerged, and does not change production.
- No payment data, customer records, rights declarations, signed contracts, DNS, production configuration, or marketing copy changed.

## Exact next actions
1. Resolve the Vercel build-rate-limit constraint through the existing owned account/project quota or wait for its normal reset; do not buy an upgrade or incur costs without explicit approval.
2. Ensure KORA CI runs on PR 585; pass the new unit tests, migration/release/money validations, TypeScript typecheck and Next.js build.
3. Review the PR diff and run test-safe auth/playback journeys: anonymous free, anonymous ad-supported, premium without/with active subscription, PPV without/with completed purchase, DB verification failure, unpublished episode, mismatched production episode, and signed-URL failure.
4. Keep PR in draft until all acceptance tests pass. Do not merge or promote without required owner approval and verified production deployment.
5. Continue the remaining KORA rights, creator revenue/payout and playback acceptance checks; contractual 70/30 versus 90/10 remains separate and unchanged.
