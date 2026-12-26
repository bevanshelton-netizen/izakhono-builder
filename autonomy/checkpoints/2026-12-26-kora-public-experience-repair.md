# KORA public experience and runtime workflow repair — 2026-12-26

## Repository / PR
- Repository: bevanshelton-netizen/Downloads
- Draft PR: #585
- Branch: fix/kora-production-playback-entitlements
- Latest commit: a4ff97d226b7346fdd497c1bc027e4482eac3687
- PR remains draft/open/unmerged; no production promotion.

## Root causes established
1. KORA public-experience guard:
   - Inspected the actual validator and home route.
   - Confirmed home route lacked an advertiser overview link and lacked the required clear explanation of creator-economy revenue and cleared-funds/verified-event viewer rewards.
   - This explains the failed checks from KORA CI and KORA TV CI, rather than an unsubstantiated generic UI defect.

2. KORA owned-runtime workflow:
   - Inspected .github/workflows/kora-owned-runtime.yml and repository tree.
   - Workflow configured setup-node npm caching against kora-network/package-lock.json, but the repository has no package-lock.json.
   - The workflow then used npm ci, which also requires a lockfile. Existing KORA CI uses npm install and the package.json is present.
   - Changed the workflow to setup Node 20 without npm cache and use npm install --no-audit --no-fund. This aligns with repository reality; subsequent workflow must verify this repair.

## Changes committed to PR branch
- kora-network/app/page.tsx:
  - Added a distinct Brand Partnerships entry linking to /advertise.
  - Added creator-economy section explaining accounting of applicable agreements and transparent revenue records.
  - Clarified viewer rewards are only allocated from cleared campaign funds after verified sponsored-view events; no earnings promise or invented creator share.
- .github/workflows/kora-owned-runtime.yml:
  - Removed cache configuration referencing missing package-lock.json.
  - Replaced npm ci with npm install --no-audit --no-fund.
- Commits:
  - 24885a9b828a722f8830676c5dcbdad14bb10cda (home experience)
  - a4ff97d226b7346fdd497c1bc027e4482eac3687 (workflow fix, latest head)

## Current checks / blockers
- Latest GitHub check-runs were queued at time of checkpoint; must retrieve final results.
- Vercel statuses still report build rate limit, retry in 24 hours. No upgrade or purchase authorised.
- No detailed Actions logs were available through connector, but public-experience failure conditions were directly verified from source.
- Playback entitlement test step had been skipped in previous CI because public-experience guard failed first. Must confirm it runs and passes after repair.
- No production routing, DNS, database, payment, rights, or legal terms changed.

## Exact next actions
1. Retrieve latest checks for commit a4ff97d226b7346fdd497c1bc027e4482eac3687 and confirm public-experience, owned-runtime, and KORA CI results.
2. If public-experience passes, inspect remaining CI failures and ensure test:playback-access executes; typecheck and Next build must pass.
3. Review KORA TV release gate and owned-runtime results; do not mark deployed/live based on CI.
4. Continue separate IZAKHONO ONE owner API error mapper work only through reviewed source branch and tests.
5. Keep PR #585 draft and production untouched until all acceptance gates pass.
