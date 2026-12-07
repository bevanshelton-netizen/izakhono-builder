# NODE01 Build Status — 2026-12-07

**Release posture: SOURCE AND DISPOSABLE-POSTGRESQL VALIDATION PASS. NOT READY FOR OWNED STAGING OR PRODUCTION.**

## Canonical identity and active integration

- NODE01 is IZAKHONO's software-defined infrastructure/control-plane platform and IP. It is software, not a physical host.
- Physical hosts, VMs and clouds are replaceable execution environments.
- Repository: [bevanshelton-netizen/izakhono-builder](https://github.com/bevanshelton-netizen/izakhono-builder).
- Active integration candidate: [PR #954](https://github.com/bevanshelton-netizen/izakhono-builder/pull/954).
- Branch: `integration/node01-mainline-sync-2026-12-07-v3`.
- Exact tested code head: `a18724b0455b66320486a1626b4fc568e6634a65`.
- PR state: OPEN, DRAFT, UNMERGED. Do not merge or deploy without separate authorization.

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

## Exact-head CI — all PASS

All four required checks passed on code head `a18724b0455b66320486a1626b4fc568e6634a65`:

- [IZAKHONO ONE and NODE01 Control Plane](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779181666) — PASS.
  - Full IZAKHONO ONE test suite — PASS.
  - Disposable PostgreSQL 16 fixture — PASS.
  - Attestation persistence SQL proposal — applied and tested in disposable PostgreSQL only.
  - Owner-session validation SQL proposal — applied and tested in disposable PostgreSQL only.
  - PostgREST private-schema exposure proposal — applied and tested in disposable PostgreSQL only.
  - Atomic attestation, audit rollback, wrong-release rejection, replay protection, key lifecycle, FORTRESS actor attribution and least-privilege RPC checks — PASS.
  - Two independent PostgreSQL sessions raced to consume one challenge; exactly one succeeded — PASS.
- [IZAKHONO ONE Checks](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779181689) — PASS, including the owner Command Centre endpoint verification.
- [NODE01 Architecture Invariant](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779181602) — PASS.
- [IZAKHONO Continuous Execution](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47779181640) — PASS.

These checks establish source and disposable PostgreSQL behavior only. The owner Command Centre endpoint check is not evidence that NODE01 itself is deployed.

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

## Remaining gates before staging or production

1. Verify the owned runtime has `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, exact `IZAKHONO_OWNER_USER_IDS`, `IZAKHONO_OWNER_MAX_TOKEN_AGE_SECONDS` and `IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS` configured in the trusted secret manager, without exposing values.
2. Confirm the actual Supabase Auth inactivity-timeout setting and mirror it exactly; use zero only if inactivity timeout is disabled. Missing or invalid configuration must keep owner administration disabled.
3. Obtain explicit owner approval before applying the owner-session SQL proposal or changing the live PostgREST exposed-schema list. The proposals were applied only to disposable CI PostgreSQL.
4. Provision an independent observer on a separate trust boundary with real health, security and immutable-release probes. It must measure the node, not echo node-supplied booleans.
5. Validate adapter/RPC payloads in isolated owned staging after the approved schema/migration steps.
6. Enroll an owned staging NODE01 runtime and verify health, security, immutable release digest, restart/recovery, drain and failover.
7. Verify the owned HTTPS/TLS edge, end-to-end smoke, rollback and security review.
8. Obtain separate explicit release authorization.

## Safety and release posture

The enrolled SentinelX execution host was last reported OFFLINE; no owned staging runtime is currently available for independent node verification. No production database migration/write, PostgREST configuration change, DNS change, secret rotation, billing change, infrastructure provisioning or NODE01 deployment has been performed. PR #954 remains draft and unmerged. No live, launched, deployed or production-ready claim is authorized.
