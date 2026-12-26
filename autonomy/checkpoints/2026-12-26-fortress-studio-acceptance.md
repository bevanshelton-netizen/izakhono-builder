# FORTRESS and Creator Studio Acceptance Update — 26 December 2026

## FORTRESS production identity and access boundary
- Vercel project `shelton-fortress` (`prj_BzXUa8HZUtQA3g55gcbmZISqRrfd`) has `live=false`, no custom domains, SSO protection enabled with `all_except_custom_domains`, and password protection disabled.
- Current production deployment `dpl_GMuDSGvwyw2u7C5uP27rxyxUh3dA` is READY, commit `3028e887eae1d8f304ae69fc384b17799b1d2686`; READY is not acceptance.
- GitHub Actions push runs on that commit failed: FORTRESS CI, FORTRESS Production Validation, FORTRESS Security Evidence, NODE01 Architecture Invariant, IZAKHONO Central Alpha Core and IZAKHONO Fast Build Compatibility.
- Jobs identified as failed include dependency-audit, windows-agent-build, connect-checks, api-tests, production-config, izakhono-deployment-contract, production-rehearsal, fast-build-compatibility, NODE01 identity and security evidence.
- GitHub job-log retrieval returned NOT_FOUND and job-step retrieval returned no steps; exact failure output is not available from current GitHub tool response. Do not guess root causes or rerun failing jobs without diagnosing the cause.
- Reviewed FORTRESS security source and tests: privileged sovereign routes require MFA; invalid roles fail closed; viewer access is a read-only surface; security engine checks tenant isolation for assets/events/incidents and denies configured actions. These tests are useful, but do not offset failed CI.
- Reviewed release workflows. They gate version consistency, migrations, API tests, CONNECT checks, Windows agent build, dependency audit, production config validation, release evidence and ephemeral Docker/PostgreSQL backup/restore rehearsal. Security evidence workflow generates CycloneDX dependency reports, OpenAPI export, evidence hashes and provenance.
- Next: recover or reproduce the failing CI output in a safe branch/review context; repair the first causal failures, rerun all affected checks, and retain evidence. Do not change production deployment, SSO, DNS or project live flag before acceptance.

## Creator Studio
- Vercel project `izakhono-creator-studio` (`prj_EOvP8N9Beyv1Bj9GF6sICbTAvKYq`) currently reports `live=false`, SSO enabled with `all_except_custom_domains`, password protection disabled, and only Vercel domains (no custom domains).
- Prior production deployment `dpl_C4cXuqsEc4h5vH7UNE8C8WLZQTis` is READY at commit `606f9abe57f166d0fc2d17f9cee26e063d502e6c`. Project now reports a newer candidate `dpl_5SeBVsq8g1yQYQt53YsAkWNEiEBm` queued for production; do not promote until inspected and accepted.
- Inspected `apps/izakhono-creator-studio/server.js`: `/api/generate` is unauthenticated at application level. Current Vercel SSO protection is therefore the only access boundary for the deployment. Since no custom domain is currently attached, all listed Vercel domains remain within the configured SSO boundary. Do not attach a custom domain or disable SSO until application-level authentication/authorization and rate limiting are implemented and tested.
- The health endpoint is unauthenticated and returns service/version metadata; keep it non-sensitive.
- Next: add an app-level session/owner authorization boundary using IZAKHONO-owned identity, CSRF protection for cookie sessions, rate limits, input-size limits and security tests; then test protected /api/generate and health route separately. Preserve SSO while doing this.

## NODE01 correction carried forward
- NODE01 software control-plane identity and general allowlisted worker are registered/healthy with no host dependency; a historical `node.inspect` job succeeded through the native lease/finish lifecycle.
- This does not prove Kora's separate image/container executor is attached. Keep Kora workload blocked until its own runtime contract is tested.

## Changes and verification
- This cycle performed source, deployment, workflow, project protection and test-definition inspection only.
- No source code or production configuration was changed; no deployment promoted; no SSO/DNS/legal/financial settings changed.
- FORTRESS deployment state: READY; project live=false; SSO boundary enabled.
- FORTRESS CI/release checks: FAILED (multiple jobs); exact log detail unavailable.
- Creator Studio deployment: previous READY; newer candidate QUEUED; project live=false; SSO enabled; API route has no in-app auth.
- Creator Studio user journey/auth acceptance: NOT VERIFIED.

## Exact next actions
1. Recover exact FORTRESS failure output and repair in source before any deployment.
2. Implement and test Creator Studio app-level authorization/rate limits in source; preserve Vercel SSO.
3. Inspect the newer queued Creator Studio candidate and current commit; do not promote until auth and acceptance tests pass.
4. Continue with Kora production journey tests and the remaining project acceptance programme.
