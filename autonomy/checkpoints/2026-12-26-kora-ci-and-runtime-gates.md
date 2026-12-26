# KORA CI and runtime gate checkpoint — 2026-12-26

## Current PR
- Repository: bevanshelton-netizen/Downloads
- Draft PR: #585
- Branch: fix/kora-production-playback-entitlements
- Head: f6bb937021d0696e2e89804419bb456acbd2239a
- PR remains open, draft, unmerged. No production promotion.

## New verified findings
- KORA CI run 425 fails at the existing `validate:public-experience` step. Migration, release-policy and money-integrity validations pass. The new playback-access test step is skipped because the earlier public-experience guard fails.
- KORA TV CI run 502 fails at its `Public experience` step after TypeScript, release-policy and money-integrity pass.
- KORA Owned Runtime Gate run 285 fails at Node setup; dependency install, typecheck, image build and health check are skipped. This is not evidence of an application build failure.
- NODE01 Architecture Invariant run 1449 passes; IZAKHONO Infrastructure Authority Gate run 294 passes; IZAKHONO Production Excellence run 745 passes; KORA Partner Gateway Gate run 481 passes.
- Vercel deployment statuses for this PR remain rate-limited; no build quota purchase or upgrade is authorised.
- Public-experience validator source was inspected. The exact failing assertion is not available from job summaries because step logs are not exposed by the connector. Do not guess which assertion failed.
- KORA workload remains explicitly `blocked` in autonomy/state.json with ownerGate `runtime-executor-attachment-required`, attempts 1826, no retryAt, image-built pending. The runner excludes `blocked` tasks from selection; therefore it is not in an active retry loop. No state change needed.
- The node adapter invokes the Kora executor in dry-run by default. It returns a waiting result when only an execution plan is available. No eligible production runtime executor or built image has been evidenced.
- KORA workload contract requires image build, container start, HTTP 200 health, public routing, trusted HTTPS, service connectivity, critical-error-free status and rollback readiness before cutover. Current Vercel routing remains the reversible capacity adapter.

## Actions
- Read-only inspection only. No task state, deployment, DNS, production database, credentials, payment records or legal terms changed.

## Exact next actions
1. Obtain full GitHub Actions logs or reproduce the public-experience validator against the exact PR tree to identify each failed assertion; repair only the actual failing assertion(s).
2. Re-run KORA CI so the new entitlement tests, typecheck and Next build execute.
3. Diagnose Node setup failure separately from application code.
4. Keep PR #585 draft until full CI and production entitlement scenarios pass.
5. Keep Kora runtime blocked until a separately defined and verified software executor, immutable image, health and routing acceptance evidence exist.
