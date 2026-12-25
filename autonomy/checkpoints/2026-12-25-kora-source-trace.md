# IZAKHONO Portfolio Execution Checkpoint — 25 December 2026 (Kora source trace)

## Kora FAQ source trace
- Rechecked the live public page: https://streamkoraafrica.com/faq still publishes a 70% Producer/Rights Holder and 30% Kora share specifically for eligible content under the Film Submission Agreement.
- Inspected the Kora project source tree in `bevanshelton-netizen/Downloads` at the exact commit attached to the production deployment (`97473dbb408a2b8433c9941fd221d7f593f9dd81`). The commit changes only `the-business-of-music/index.html`; the Kora source tree at that commit contains no FAQ route/file and no FAQ-named component. Current `kora-network/app/page.tsx`, `middleware.ts`, `next.config.ts` likewise contain no 70/30 or 90/10 FAQ text and no explicit FAQ rewrite.
- Therefore the live FAQ content is not yet traced to a source file in the deployed Kora repository tree. It may be supplied by a separate content source, a route not present in this repository, or a different serving layer; none is proven. Do not edit a guessed file.
- Kora's creator agreement source exists at `kora-network/app/legal/creator-agreement/page.tsx` and its acceptance flow under `app/legal/creator-agreement/accept`. The actual agreement language and any signed agreement model still require inspection before policy alignment.
- No public legal/contractual wording was changed. Owner/legal confirmation remains required before changing the 70/30 statement to 90/10.

## Kora Vercel project state
- Production deployment `dpl_Hw8gnqXk7Yi2uaKYxmSmZZT8obgY` is READY, target production, and aliases include `streamkoraafrica.com`.
- The Kora project record reports `live=false`, SSO protection enabled for `all_except_custom_domains`, and a newer READY deployment `dpl_yURCR1FnPhne96qwRefAgxvBRz5N` with target `null`. The custom domain remains listed on the project. No preview promotion or project live-setting change was made.
- A production READY record does not establish user-journey acceptance; public FAQ remains reachable.

## IZAKHONO ONE / Kora infrastructure findings retained
- WebStart project remains ACTIVE_HEALTHY.
- API v39's generic catch maps thrown errors to 400; exact earlier request exception remains unknown because SQL log/definition retrieval timed out. Owner verification/linking rules remain unchanged.
- Kora execution adapter remains dry-run by default and uses local Docker in its non-dry-run path. No authenticated owned runtime executor is attached to the selected logical Software NODE. Workload task remains blocked and excluded from runner auto-selection.

## Verification
- Live FAQ text and revenue split: verified by public page inspection.
- Exact Kora deployment commit metadata: verified from Vercel deployment and Git commit.
- FAQ source file/route: not found in the exact repository tree; unresolved source attribution.
- Kora production alias and preview target distinction: verified from Vercel project/deployment records.
- No production deployment promotion, project setting change, DNS change, or contractual text change.

## Exact next action
1. Inspect the creator agreement source, legal terms, database agreement templates and any agreement snapshots/signature records. Determine which revenue split is contractually approved for which content class; do not change terms without owner/legal confirmation.
2. Identify the serving layer for `/faq` by inspecting Vercel routing/build metadata and any connected CMS/content source. Do not invent or add a new FAQ route until the actual route owner is identified.
3. Continue Kora playback, creator onboarding, payout and rights acceptance using existing production code and test-safe data.
