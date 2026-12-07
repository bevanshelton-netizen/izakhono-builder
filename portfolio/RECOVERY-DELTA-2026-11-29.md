# Portfolio Recovery Delta — 2026-11-29

This delta records new verification and remediation after the first recovery register. It does not imply that any product is live or approved for production.

## IZAKHONO HOST / MAIL

### Canonical workstream
- PR #817 remains the mainline integration candidate for Stalwart MAIL + HOST provisioning: https://github.com/bevanshelton-netizen/izakhono-builder/pull/817
- The candidate branch `feat/mail-hosting-mainline-v2` was inspected at commit `ce49a4e6e8988a247f977735ea72594a73cc4be6`.
- CI identified two independent blockers:
  1. `products/izakhono-mail/src/dns-control.mjs` contained an accidental duplicate/truncated block and failed Node syntax validation at line 148 (`Unexpected token ')'`).
  2. MAIL shell validation failed ShellCheck for SC2016 in `ops/PROVIDER-ACCEPTANCE.sh` and SC2034 in the bootstrap and restore retry loops.
- Repairs were committed to the same branch, preserving the canonical Stalwart design:
  - `c783f69e5908ff4223556eca11938202030987e5` — remove malformed duplicate DNS parser tail.
  - `dd63f04b9bb50ac3ce8d1e3053e7673cb79cb678` — document intentional positional-argument use for ShellCheck.
  - `816667ef9d7296b5e00a9cb08fb2bc4c6edfb1d2` — replace unused bootstrap loop variable.
  - `1223ecf655be57cccf6450f78999a06b48ec572a` — replace unused restore loop variable.
- These commits have not yet produced a returned PR-triggered workflow run in the connected GitHub status lookup. Recheck CI before any merge.
- The independent test-hardening PR #819 reported 10 passing workflows at head `4e92e7210801bb977fe3ee2e3d2afe3733983f1c`, including HOST smoke tests, encrypted backup archive validation and NODE01 identity checks. It is a separate PR and its mergeability status must be refreshed before merge.
- PR #816 is an overlapping older MAIL implementation branch. Do not merge it alongside #817.
- No DNS, MX, SPF, DKIM, DMARC, PTR, mail transport, external delivery or mailbox acceptance has been verified for a live domain. No production traffic or live DNS has been changed.

## $7 Topic PDF Publishing Programme

- PR #813 remains the authoritative separate topic-PDF workstream: https://github.com/bevanshelton-netizen/izakhono-builder/pull/813
- At head `6bd0dfbc70de6722d423361df87f31acdc687d41`, the returned workflow list showed eight passing checks: Topic PDF Catalogue CI, J.A.R.V.I.S. isolated validation, NODE01 Architecture Invariant, Builder customer auth tests, Builder CI, OpenAI Independence CI, Application Manifest Validation and Edu-Build Public Gateway.
- The branch includes migrations 0032–0039, including checkout orders, and a dedicated iKhokha checkout integration specification. Passing CI is not proof that iKhokha credentials, checkout, signed webhooks, refunds, entitlements or settlement reconciliation are live.
- PR #813 remains draft and currently reports non-mergeable. Resolve branch/base conflicts and complete legal, tax, consumer, payment, email, renderer, storage and production acceptance gates before launch.
- Keep the $7 topic guide storefront separate from SHELTONAIR and the full-length book collection.

## FORTRESS Compliance Intelligence

- PR #150 remains a draft public static portal plus architecture documents, not the authenticated operational compliance application.
- Its last known head `54daa55a034dbc334ddf5280e94305184f854452` had failures in NODE01 Architecture Invariant and FORTRESS Production Validation. The available workflow-log blob returned 404, and the job-step endpoint returned no step detail. Exact failing files/commands therefore remain unconfirmed.
- Do not weaken NODE01 rules or alter production validation to force a pass. Re-run or retrieve fresh check logs and fix the actual failing source.
- Dedicated Vercel project exists but no deployment has been verified; the previous deployment attempt hit the account daily deployment quota.
- The static portal enquiry form is local-only and sends/stores nothing. No live screening or identity provider is connected.

## Release discipline

- A passing workflow is repository-level evidence only; it is not public-service acceptance.
- No PR merge, Vercel promotion, production DNS change, database reactivation, paid provider subscription or infrastructure purchase is authorised by this delta.
- Before production: verify exact source/head, green required checks, migrations, auth, tenant isolation, DNS/TLS, external delivery, backup/restore, security/privacy, legal/regulatory scope and owner acceptance.
