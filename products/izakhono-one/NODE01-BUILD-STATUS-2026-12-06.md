# NODE01 Build Status — 2026-12-07

> Historical checkpoint. The current integration status and release gates are maintained in [NODE01-BUILD-STATUS-2026-12-07.md](./NODE01-BUILD-STATUS-2026-12-07.md). Earlier PR/branch/head references below are retained as historical evidence and are not the active integration target.

**Release posture: SOURCE AND DISPOSABLE-DATABASE VALIDATION PASS; NOT READY FOR STAGING OR PRODUCTION.**

## Canonical identity

- NODE01 is IZAKHONO's software-defined infrastructure/control-plane platform and IP.
- NODE01 is software, not physical hardware.
- Physical hosts, VMs and cloud environments are replaceable execution environments.
- Repository source of truth: `bevanshelton-netizen/izakhono-builder`.
- Active PR: [#921 — Integrate NODE01 node-control routes into IZAKHONO ONE](https://github.com/bevanshelton-netizen/izakhono-builder/pull/921).
- PR state: OPEN, DRAFT, UNMERGED.
- Branch: `feature/node01-control-api-integration-2026-12-05`.
- Latest verified source head: `eb347d65b7b3789680f97230c6621fefbf8eb365`.

## Implemented controls

- IZAKHONO ONE node-control API routes are integrated.
- Heartbeats prove liveness only; they cannot self-certify health, security posture or release revision.
- Workload authorization and readiness require independently corroborated health and security evidence.
- Ed25519 node-key enrollment, rotation, revocation, short-lived challenges and signed attestation verification are implemented.
- The HTTPS observer adapter verifies signed provider evidence, provider identity, freshness/expiry and exact challenge, nonce, node, workload, environment, release and statement-digest bindings.
- Attestation persistence is designed as an atomic transaction: consume challenge, record evidence, update readiness and append audit event.
- Missing identity, missing observer, stale/mismatched evidence, invalid signature, replay, wrong release, or audit/persistence failure remain fail-closed.
- The shared control bearer is not accepted as owner identity for key lifecycle or challenge administration.

## Latest exact-head CI — all PASS

All five applicable GitHub Actions workflows passed on `eb347d65b7b3789680f97230c6621fefbf8eb365`:

- [IZAKHONO ONE and NODE01 Control Plane](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47761965202) — PASS.
  - Full IZAKHONO ONE test suite — PASS.
  - PostgreSQL 16 disposable integration — PASS.
  - Concurrent replay test using two independent PostgreSQL sessions — PASS. Exactly one transaction consumed the challenge; the other was denied; one evidence receipt and one readiness transition remained.
  - Audit-write failure rollback, wrong-release rejection, replay denial, key rotation/revocation and RPC permission tests — PASS.
- [NODE01 Architecture Invariant](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47761965064) — PASS.
- [IZAKHONO ONE Checks](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47761965094) — PASS.
- [IZAKHONO ONE Validation](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47761965109) — PASS.
- [IZAKHONO Continuous Execution](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47761965072) — PASS.

These results prove code and disposable PostgreSQL behavior on the exact head. They do not prove a live Supabase migration, independent observer, owned staging runtime or production deployment.

## Identity and FORTRESS boundary

- The existing FORTRESS module supplies authorization policy/RBAC. It does not authenticate users or verify identity-provider tokens.
- No trusted owner identity provider is currently configured in the IZAKHONO ONE runtime.
- The owner identity callback therefore remains unconfigured and attestation administration intentionally fails closed.
- Do not invent an owner identity, trust user-editable metadata, or treat a control bearer as owner proof.
- The provider must be selected/configured and must verify token signature, issuer, audience, expiry, session revocation and the explicit owner allow-list before key lifecycle/challenge operations can be enabled.

## Database and live-infrastructure boundary

- The SQL files remain proposals; no production migration or RPC deployment has been applied.
- The proposal applies successfully to the disposable PostgreSQL 16 CI fixture.
- The connected Supabase project remains unchanged. Metadata-only inspection identified the existing `one.node_registry` and `one.node_events` tables and confirmed no attestation key/challenge/evidence tables or RPCs were present in the inspected live schema.
- Full proposal compatibility with every live constraint, trigger, index, grant, policy and RPC convention remains a review gate.
- No application rows, student records, credentials, tokens or secrets were read for this work.
- The independent observer service and its actual health/security probes are not provisioned.
- SentinelX enrolled host was last reported OFFLINE; no owned staging runtime verification is available.
- No owned staging database adapter-to-RPC validation, real node enrollment, HTTPS/TLS edge test or restart/drain/failover test has been completed.

## Remaining gates

1. Select/configure a trusted owner identity provider and verify its signed claims, session revocation and owner authorization.
2. Complete full live-schema SQL review; only then prepare a controlled migration for separate approval.
3. Provision the independent observer and real health/security/release measurement probes.
4. Validate the Supabase adapter and RPC payloads in isolated owned staging.
5. Enroll an owned staging NODE01 runtime and verify immutable release digest, health, security, restart/recovery, drain and failover.
6. Verify owned HTTPS/TLS and end-to-end smoke behavior.
7. Complete security review and obtain explicit release authorization.

## Safety and release posture

No production database writes or migrations, DNS changes, secret rotations, billing changes, infrastructure provisioning or deployments have been performed. PR #921 remains draft and unmerged. No live, launched, deployed or production-ready claim is authorized.


## 10. Mainline integration and owner-session hardening — 2026-12-07

**Current integration candidate:** [PR #949](https://github.com/bevanshelton-netizen/izakhono-builder/pull/949), branch integration/node01-mainline-sync-2026-12-07-v2. It is OPEN, DRAFT and UNMERGED. This is the current mainline-based candidate; earlier PR #921 is retained as a superseded draft/audit record.

### Owner identity and active-session gate

The mainline integration now requires:
- exact Supabase JWT issuer and authenticated audience/role;
- allow-listed owner subject, signed subject matching the Auth /auth/v1/user response;
- expiry, issued-at, optional not-before, session UUID and maximum token lifetime checks;
- a required explicit IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS setting;
- a service-role call to one.validate_owner_session(session_id,user_id,idle_timeout) before the owner callback returns a principal;
- session_verified === true at the attestation API boundary.

The session RPC is SECURITY DEFINER, pinned to pg_catalog, returns only a boolean, and is executable only by service_role. It checks the session ID/user binding, session row existence, not_after, and the configured inactivity window using refreshed_at. The migration proposal requires the migration role to have SELECT on auth.sessions; it does not grant direct session-table access to runtime service_role.

### PostgREST schema exposure gate

Read-only live configuration review recorded that one is not in the current PostgREST exposed-schema list (public,graphql_public,storage,identity). The adapter calls RPCs in schema one; they will fail closed until that schema is exposed. A separate proposal, database-proposals/postgrest-one-schema-exposure.sql, preflights RLS and public-role schema/table privileges, adds one to the authenticator role's exposed-schema setting, and reloads PostgREST. It contains no GRANT statements. This is a live configuration change and remains proposal-only; do not apply without explicit owner approval.

### PostgreSQL integration evidence

The disposable PostgreSQL 16 workflow on code head 210d0c1aa853c8dae2250a5f9b04d67acd5c7486 passed:
- full IZAKHONO ONE test suite;
- attestation and owner-session SQL proposal application;
- PostgREST schema-exposure proposal application in the fixture;
- active, missing/revoked, mismatched-user, expired and idle-expired session cases;
- service-role denial of direct Auth session table access;
- RPC execution grants and definer-owner privilege checks;
- attestation audit rollback, key lifecycle, replay denial and two-session concurrent challenge-consumption race.

Key workflow evidence:
- [Control Plane / PostgreSQL 16 integration — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216347)
- [ONE Checks — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216422)
- [ONE Validation — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216344)
- [NODE01 Architecture — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216358)
- [Gateway Check — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216307)
- [Builder CI — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216367)
- [FLOW CI — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216380)
- [Public Pages build — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216384)
- [OpenAI Independence — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216309)
- [External Hub Probe — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216440)
- [External Resilience — PASS](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47774216370)

The workflow was also updated to run on integration/** branch pushes, not only feature/**; this ensures the current mainline integration branch receives the dedicated control-plane CI.

### Remaining release gates

1. Verify the actual owned runtime values for SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IZAKHONO_OWNER_USER_IDS, IZAKHONO_OWNER_MAX_TOKEN_AGE_SECONDS and IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS without exposing secrets.
2. Confirm the project's actual Supabase Auth inactivity-timeout setting and mirror it exactly; explicitly use zero only if disabled.
3. Obtain explicit owner approval before applying the owner-session SQL proposal or PostgREST exposed-schema configuration change to live Supabase.
4. Provision and independently verify the real observer and health/security/release probes.
5. Validate Supabase adapters/RPCs in isolated owned staging after the approved schema exposure and migration steps.
6. Enroll an owned staging NODE01 runtime and verify health, security, immutable release digest, restart/recovery, drain and failover.
7. Verify owned HTTPS/TLS edge, end-to-end smoke, security review and rollback evidence.
8. Obtain explicit release authorization. No merge or production deployment is implied by CI green.

No live Supabase migrations, grants, role settings, PostgREST exposure changes, data writes, DNS changes, secret rotations, billing changes, host provisioning or deployments were performed.


## 11. Latest-mainline verification — 2026-12-07

This section supersedes the earlier PR #921 and PR #949 status references above.

**Active integration candidate:** [PR #954](https://github.com/bevanshelton-netizen/izakhono-builder/pull/954), branch `integration/node01-mainline-sync-2026-12-07-v3`, exact head `9b167ca0da1a34d03dfd7d58e3dbc17d3b446092`, based on current mainline `567313a0437ed8cd39379dcd0012734dd61ca9d2`. PR #954 is OPEN, DRAFT and UNMERGED. It was reconstructed from current mainline and preserves five intervening mainline commits. It ports all 37 NODE01 integration files. PR #949 is superseded and retained as the fully validated prior candidate; PR #921 and #942 are historical records only.

### Exact-head CI — PR #954

All 12 applicable workflows passed on exact head `9b167ca0da1a34d03dfd7d58e3dbc17d3b446092`:
- [IZAKHONO ONE and NODE01 Control Plane](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957097) — PASS; full IZAKHONO ONE suite and disposable PostgreSQL 16 attestation integration both passed.
- [IZAKHONO Builder CI](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957066) — PASS.
- [IZAKHONO ONE Checks](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957417) — PASS.
- [IZAKHONO ONE Validation](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957418) — PASS.
- [NODE01 Architecture Invariant](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957111) — PASS.
- [Application Manifest Validation](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957115) — PASS.
- [OpenAI Independence CI](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957070) — PASS.
- [Gateway Check](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957401) — PASS.
- [External Hub Probe](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957414) — PASS.
- [External Resilience](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957403) — PASS.
- [FLOW CI](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957062) — PASS.
- [Public Pages build](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47776957394) — PASS; deploy is correctly skipped on a pull request.

CI proves source and disposable-database behavior only. It does not establish live Supabase compatibility, an active independent observer, an owned staging runtime or production readiness.

### Separate Pages deployment gate

[PR #955](https://github.com/bevanshelton-netizen/izakhono-builder/pull/955) restores the `ENABLE_GITHUB_PAGES == 'true'` opt-in gate on the external Pages deploy job. Its build, manifest and architecture checks passed; the deploy job was skipped as expected. PR #955 remains OPEN, DRAFT and UNMERGED. No Pages deployment was triggered.

### Current live-infrastructure boundary

The connected Supabase project remains unchanged. The `one` schema is not in the live PostgREST exposed-schema list; the session-validation, node-control atomic commit and attestation RPC proposals have not been applied. The owner-session validator remains fail-closed until its narrowly scoped proposal and PostgREST exposure are separately reviewed and approved. No direct `auth.sessions` access is granted to service_role.

The latest owned-host inventory remains unavailable for real staging: zero connected SentinelX hosts and one previously enrolled host offline. The independent observer and real health/security/release probes therefore remain unverified. No provisioning or re-enrollment was performed.

**Release posture remains NOT READY FOR STAGING OR PRODUCTION.** No merge, live database migration, schema exposure, grant, secret rotation, DNS, billing, host provisioning or deployment is authorized by green CI.
