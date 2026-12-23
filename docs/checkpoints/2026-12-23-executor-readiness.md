# Execution checkpoint — 2026-12-23

## Project
IZAKHONO Builder / NODE01 software execution fabric

## Change made
- Added `workerExecutorReadiness()` to `registry/worker-supervisor.ts`.
- `GET /workers/status` and the worker pump now expose whether the read-only build verifier is attached, the provider identity, the fail-closed reason, and required configuration names.
- Added regression assertions for both configured and unconfigured executor states in `registry/worker-supervisor.contract.test.ts`.
- This is diagnostic hardening; it does not claim that an executor is deployed or that a build has run.
- NODE01 remains a logical software identity. No physical-machine dependency was introduced.

## Git commits
- Worker supervisor diagnostics: `2e820677a5707386538265514dfe5a6cb1d01d9d`
- Regression assertions: `d6777e11e6718d454cb5ea81154bd8040d674e54`
- Branch: `feat/sovereign-platform-stack`

## Verification
- Re-fetched both changed files from GitHub after commit: expected helper, readiness fields, and regression assertions are present.
- Fetched commit metadata: commit `d6777e11e6718d454cb5ea81154bd8040d674e54` exists.
- GitHub combined status returned no checks for this feature-branch commit. No test execution or deployment is claimed.
- Existing repository contract test command is `npm run registry:supervisor-test`; it still needs an actual CI run.

## Blocker
- `registry/worker-persistent.ts` only creates the read-only build handler when both `GITHUB_TOKEN` and `BUILD_ALLOWED_REPOSITORIES` are present.
- The available connected tools do not expose the deployed registry runtime's secret/configuration store or its deployment control plane. Therefore the live executor attachment cannot yet be inspected or safely changed here.
- The separate Vercel execution dashboard has a READY production deployment, but the project reports `live: false`, SSO protection is enabled for its non-custom domains, and no runtime logs were returned in the recent 30-minute window. This is not proof of a functioning executor.

## Exact next action
1. Use an already-connected IZAKHONO-owned control-plane route to inspect the deployed registry worker's non-secret configuration presence and deployment revision.
2. If the two required settings are present, call `/workers/status` and verify `executor.ready=true`; if absent, prepare the exact configuration change without inventing or exposing credentials.
3. Run `npm run registry:supervisor-test` in CI and capture the result before promoting any code.
4. Continue with IZAKHONO ONE authenticated customer journeys, then Kora reconciliation/testing. Do not restore inactive databases or incur costs without approval.


## Kora follow-on inspection
- Public homepage `https://streamkoraafrica.com/` opened successfully; partner page `/partner-with-kora` also opened.
- Partner page advertises channel partner revenue sharing under a current Partner Channel Agreement, but does not publicly specify the 90/10 split.
- Latest Kora Vercel deployment inspected: `dpl_yURCR1FnPhne96qwRefAgxvBRz5N`, READY but `target: null` (preview/non-production). Latest identified production deployment: `dpl_Hw8gnqXk7Yi2uaKYxmSmZZT8obgY`, READY, commit `97473dbb408a2b8433c9941fd221d7f593f9dd81`.
- Kora project metadata currently reports `live: false` even though its custom domain is verified and the public homepage responds. Do not equate Vercel READY or verified domain with full product acceptance.
- Registration route could not be inspected with the public web reader; authentication, watchlist, playback, creator onboarding, royalty calculations and actual settlement remain unverified.
- Next Kora task: inspect the current partner agreement and internal royalty/ledger implementation; verify the 90/10 allocation with tests and sample calculations without initiating payouts or changing terms.


## FORTRESS deployment repair triage
- Latest `SHELTON-FORTRESS` main commit inspected: `3028e887eae1d8f304ae69fc384b17799b1d2686`; GitHub combined checks include successful `shelton-fortress` and `shelton-fortress-ai` deployments, but failing `fortress-compliance-intelligence` and `izakhono-financial` Vercel deployments.
- `fortress-compliance-intelligence` failed with `NOW_SANDBOX_WORKER_ROOTDIR_NOT_EXIST`: configured root `apps/compliance-portal` does not exist.
- `izakhono-financial` failed with the same error: configured root `apps/izakhono-financial` does not exist.
- `shelton-fortress` deployment `dpl_GMuDSGvwyw2u7C5uP27rxyxUh3dA` is READY on production, but project metadata says `live: false`; SSO protection is enabled for non-custom domains.
- No Vercel project settings were changed because the correct replacement root directories have not been established from repository contents. Do not point these projects at `apps/api` merely because a recent commit changed a test file there.
- Next FORTRESS action: inspect the repository's actual application directory layout and package/build entrypoints; then correct only the two stale Vercel root-directory settings and verify new production deployments. No promotion or public-live claim until route, auth and security checks pass.


## THE BUSINESS OF MUSIC follow-on inspection
- Vercel project `the-business-of-music` latest deployment `dpl_AxAVKB1ihyezGAStqTD1gDmyFjL2` is READY and marked production; source is `izakhono-builder` main commit `98930debe2f74ac9a15ad059ef91279b827d4b8a`.
- Project metadata still reports `live: false`; only the verified Vercel project domain `the-business-of-music.vercel.app` is attached; no custom domain is listed.
- Public web reader could not open the Vercel domain, so public accessibility, checkout, authenticated access and digital fulfilment are not verified.
- Next book task: inspect the app's checkout, iKhokha payment verification, delivery entitlement and file-download flow in source; test with non-financial sandbox fixtures only. Never trigger a real payment or send a buyer fulfilment message during verification.


## CI and regression-test wiring
- GitHub Actions run `51377201870` (`IZAKHONO Continuous Execution`) completed successfully on commit `e191b8d0f45f6f9bf69c8674d011b65373944173`. Its steps passed: credits-free native execution, native-only Builder routing, local model runtime contract/provisioner, native Builder end-to-end tests, NODE registry freshness, owned NODE failover, KORA workload/routing gates, retry backoff, continuous execution and state persistence.
- The successful run did not execute the new `registry:supervisor-test` suite. The separate `NODE01 Architecture Invariant` run `51377201984` remained queued at last inspection.
- Updated `.github/workflows/ci.yml` in this feature branch to include `feat/sovereign-platform-stack` in push triggers and run `npm run registry:supervisor-test`. Commit: `e45ba63b42e339e9d65a0bf8b9e3ae03ebc85894`.
- No CI run or test result for the new CI change was visible at checkpoint time; the targeted regression suite remains pending verification.


## Follow-up cycle — CI and NODE01 invariant verified
- On commit `ba1163b3ec118ebe1af45d4a8cf5e074eae248fe`, GitHub Actions run `51377523959` (`IZAKHONO Builder CI`) completed successfully.
- Job `158738338042` completed successfully. Crucially, step 12, `Validate registry worker supervisor and executor contracts`, passed. This executes the newly wired `npm run registry:supervisor-test` regression suite.
- NODE01 Architecture Invariant run `51377523898` completed successfully; job `Enforce NODE01 is software` passed. This verifies the architecture guard against treating NODE01 as a physical machine.
- Continuous execution run `51377523786` was cancelled. Do not count it as a successful execution cycle; investigate its run/job details separately before retrying.
- FORTRESS root-directory inspection confirmed that neither `apps/compliance-portal` nor `apps/izakhono-financial` exists on SHELTON-FORTRESS main. Existing app directories include `apps/api`, `apps/connect`, `apps/host`, `apps/izakhono-one`, and platform services. The Vercel roots cannot safely be changed to an arbitrary directory: compliance has no matching app directory, and `apps/api` is a Python service, not a verified Next.js financial application.
- No FORTRESS project settings changed. Exact next FORTRESS action: identify the correct source repository/application for both projects or build the missing applications under their intended product specifications before configuring Vercel roots. Keep the two failing projects non-live until then.
- Executor diagnostic code and regression tests are now verified by CI, but deployed runtime readiness remains unverified because runtime secret/configuration presence cannot be inspected through the available control-plane tools.


## Further project cycle — EDU-BUILD 360 and THE CHANCELLOR
- EDU-BUILD ECD360 repository `bevanshelton-netizen/edubuild-ecd360` inspected. Manifest remains explicitly `PRE_PRODUCTION`, `NOT YET PUBLIC`; it declares the dedicated Supabase project unavailable in the connected control plane, live payments disabled, real child data disabled, real payroll finalisation disabled, and backup/restore/rollback evidence pending.
- Latest inspected ECD360 push run set on commit `c2603bf0e663dbb989c71a4bffae0cbf6e994cce` (2026-12-22) contains failures in Central Alpha Core, Production Excellence, NODE01 architecture invariant, NODE01 deploy and GitHub Pages failover. Workflow job logs are not retrievable from the connected GitHub endpoint (the jobs API returned no step details and log artifacts returned BlobNotFound); no cause was fabricated.
- Independently replayed the complete static Production Excellence contract against current main-branch source files through GitHub retrieval: all 16 checks passed (profile marker, four premium CSS requirements, responsive CSS, HTML metadata, duplicate IDs, image alt attributes, three Nginx security headers, and the public go-live readiness field). This does not replace the missing hosted workflow logs.
- The ECD360 Central Alpha reusable workflow validates the v3 manifest, build context, Dockerfile, and required infrastructure declaration. Current manifest declares build context `.`, Dockerfile `Dockerfile`, port 8080, `/healthz`, and `NOT YET PUBLIC`; the required Dockerfile and Windows packager exist. The failed hosted job still lacks retrievable step-level output, so no speculative change to its workflow pin or manifest was made.
- THE CHANCELLOR latest inspected main-branch run set (commit `888d369f73a3edf113f5e47c40c981445801fed3`) passed Alpha build + container health gate, Production Excellence, Production Smoke Check, NODE01 Architecture Invariant and Chancellor v1 CI. This verifies CI/container health only, not full public authentication, persistence, payment and file-delivery acceptance.
- Exact next actions: (1) recover ECD360 Central Alpha/Production Excellence job logs or reproduce the same validators in a connected execution environment, then repair the first evidenced failure; (2) keep Supabase inactive and all money/data gates disabled until explicit cost and data-governance approval; (3) run THE CHANCELLOR public-route, auth, file-storage and sandbox payment acceptance before any live payment switch.
