# NODE01 Build Status — 2026-12-08

**Release posture: SOURCE AND DISPOSABLE-POSTGRESQL VALIDATION PASS. NOT READY FOR OWNED STAGING OR PRODUCTION.**

## Canonical identity and active integration

- NODE01 is IZAKHONO's software-defined infrastructure/control-plane platform and IP. It is software, not a physical host.
- Physical hosts, VMs and clouds are replaceable execution environments.
- Repository: [bevanshelton-netizen/izakhono-builder](https://github.com/bevanshelton-netizen/izakhono-builder).
- Active integration candidate: [PR #954](https://github.com/bevanshelton-netizen/izakhono-builder/pull/954).
- Branch: `integration/node01-mainline-sync-2026-12-07-v3`.
- Exact tested code head at this checkpoint: `6dd010697118e50e1c0bc845bb3e0d93c09f4d12`.
- PR state at this checkpoint: OPEN, DRAFT, UNMERGED. Do not merge or deploy without separate authorization.

## Implemented source controls

- IZAKHONO ONE node-control API routes for registration, identity-only heartbeat, workload authorization and drain.
- Heartbeats cannot self-certify health, security posture or release revision.
- Workload authorization requires fresh heartbeat and independently corroborated health and security evidence.
- Ed25519 node-key enrollment, rotation, revocation, one-time short-lived challenges and signed node-attestation verification.
- Independent HTTPS observer evidence verification using a pinned Ed25519 provider key, signed response, freshness and exact challenge/node/workload/environment/release/statement-digest binding.
- Attestation persistence is atomic: challenge consumption, evidence receipt, node readiness update and audit append commit together or roll back.
- Concurrent two-session PostgreSQL test proves one-time challenge consumption: exactly one commit succeeds and the competing attempt is rejected.
- Supabase adapters accept HTTPS origin URLs only, reject credentials/query/fragment/non-root paths, reject redirects and are pinned to the private `one` schema.
- Owner authentication verifies Supabase JWT issuer/audience/role/subject/time claims, checks the explicit owner UUID allow-list, validates the user at Supabase Auth `/auth/v1/user`, and verifies the exact active session through a narrow RPC.
- Attestation core requires a session-verified owner; attestation administration also requires FORTRESS authorization.
- Key enrollment, rotation, revocation and challenge events carry the FORTRESS actor identity and action in their durable audit payload.
- The shared control bearer is not accepted as owner identity for key lifecycle or challenge administration.

## Exact-head CI — all 12 PASS

All 12 applicable GitHub Actions workflows completed successfully on exact code head `6dd010697118e50e1c0bc845bb3e0d93c09f4d12`:

- [IZAKHONO Application Manifest Validation](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518743) — PASS.
- [NODE01 Architecture Invariant](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518543) — PASS.
- [IZAKHONO ONE External Hub Probe](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518315) — PASS.
- [IZAKHONO Public Pages](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518453) — PASS.
- [OpenAI Independence CI](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518333) — PASS.
- [IZAKHONO ONE Gateway Check](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518232) — PASS.
- [IZAKHONO ONE Checks](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518223) — PASS.
- [IZAKHONO FLOW CI](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518220) — PASS.
- [IZAKHONO ONE External Resilience](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518413) — PASS.
- [IZAKHONO ONE Validation](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518229) — PASS.
- [IZAKHONO ONE and NODE01 Control Plane](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518308) — PASS.
  - Full IZAKHONO ONE test suite — PASS.
  - Disposable PostgreSQL 16 fixture and proposed SQL validation — PASS.
  - Atomic attestation, audit rollback, wrong-release rejection, replay protection, key lifecycle, FORTRESS actor attribution and least-privilege RPC checks — PASS.
  - Two independent PostgreSQL sessions raced to consume one challenge; exactly one succeeded — PASS.
- [IZAKHONO Builder CI](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779518454) — PASS.

These checks establish source and disposable PostgreSQL behavior only. They do not prove a live Supabase migration, independent observer, owned staging runtime or production deployment.

## Preview deployment status

Cloudflare's GitHub integration reported successful branch-preview builds for the PR head and the separate Pages-safeguard PR. The preview URLs were not independently reachable through the available external verification path during this checkpoint. Treat them as provider-reported preview deployments, not as independently health-verified runtime evidence or production releases.

## Read-only live Supabase inventory

Connected project: **IZAKHONO WebStart** (`yfawrenhudjomhnglfhq`), metadata status ACTIVE_HEALTHY.

Metadata-only checks confirmed:

- `one.node_registry` and `one.node_events` exist and have RLS enabled.
- The inspected node tables have primary-key constraints/indexes only; no non-internal triggers or explicit RLS policies were found in the inspected inventory.
- `service_role` has schema USAGE but not CREATE on `one`; `anon` and `authenticated` have no schema USAGE and no table CRUD privileges in `one`.
- `service_role` has SELECT/INSERT/UPDATE on `one.node_registry` and INSERT only on `one.node_events`.
- The live `auth.sessions` table contains `id`, `user_id`, `created_at`, `refreshed_at` and `not_after` with the expected UUID/timestamp types.
- Runtime `service_role` has no SELECT or UPDATE on `auth.sessions`; the proposed SECURITY DEFINER function owner performs the narrow read and returns only a boolean.
- Current PostgREST exposed-schema metadata is `public,graphql_public,storage,identity`; `one` is not yet exposed.
- The proposed attestation tables and RPCs are not present in the live schema inventory.

No application rows, student records, customer content, credentials, tokens or secrets were queried. No live DDL, grants, policies, PostgREST settings, migrations or writes were performed.

## Runtime and host availability

The current SentinelX inventory reports zero connected hosts. One prior host enrolment is offline, but its reported hostname does not establish that it is the user's laptop or a usable owner-controlled machine. No physical device is assumed or designated as an IZAKHONO staging host. There is currently no connected SentinelX execution host for staging operations.

## Remaining gates before staging or production

1. Establish an actual owner-controlled runtime environment and verify its identity and access before designating it as staging.
2. Verify the owned runtime has `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, exact `IZAKHONO_OWNER_USER_IDS`, `IZAKHONO_OWNER_MAX_TOKEN_AGE_SECONDS` and `IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS` configured in the trusted secret manager, without exposing values.
3. Confirm the actual Supabase Auth inactivity-timeout setting and mirror it exactly; use zero only if inactivity timeout is disabled. Missing or invalid configuration must keep owner administration disabled.
4. Obtain explicit owner approval before applying the owner-session SQL proposal or changing the live PostgREST exposed-schema list. The proposals were applied only to disposable CI PostgreSQL.
5. Provision an independent observer on a separate trust boundary with real health, security and immutable-release probes. It must measure the node, not echo node-supplied booleans.
6. Validate adapter/RPC payloads in isolated owned staging after the approved schema/migration steps.
7. Enroll an owned staging NODE01 runtime and verify health, security, immutable release digest, restart/recovery, drain and failover.
8. Verify the owned HTTPS/TLS edge, end-to-end smoke, rollback and security review.
9. Obtain separate explicit release authorization.

## Safety and release posture

No production database migration/write, PostgREST configuration change, DNS change, secret rotation, billing change, infrastructure provisioning or NODE01 production deployment has been performed. PR #954 remains draft and unmerged. No live, launched, deployed or production-ready claim is authorized.
