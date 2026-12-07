# NODE01 Build Status — 2026-12-07

**Release posture: SOURCE AND DISPOSABLE-DATABASE VALIDATION PASS; NOT READY FOR STAGING OR PRODUCTION.**

## Canonical identity

- NODE01 is IZAKHONO's software-defined infrastructure/control-plane platform and IP.
- NODE01 is software, not physical hardware.
- Physical hosts, VMs and cloud environments are replaceable execution environments.
- Repository source of truth: `bevanshelton-netizen/izakhono-builder`.
- Active PR: [#921 — Integrate NODE01 node-control routes into IZAKHONO ONE](https://github.com/bevanshelton-netizen/izakhono-builder/pull/921).
- PR state: OPEN, DRAFT, UNMERGED.
- Branch: `feature/node01-control-api-integration-2026-12-05`.
- Latest verified source head for this report: `85a1e4ba7431fbb8450227488de6100913bf2ea0`.

## Implemented controls

- IZAKHONO ONE node-control API routes are integrated.
- Heartbeats prove liveness only; they cannot self-certify health, security posture or release revision.
- Workload authorization and readiness require independently corroborated health and security evidence.
- Ed25519 node-key enrollment, rotation, revocation, short-lived challenges and signed attestation verification are implemented.
- The HTTPS observer adapter verifies signed provider evidence, provider identity, freshness/expiry and exact challenge, nonce, node, workload, environment, release and statement-digest bindings.
- Attestation persistence is designed as an atomic transaction: consume challenge, record evidence, update readiness and append audit event.
- Missing identity, missing observer, stale/mismatched evidence, invalid signature, replay, wrong release, or audit/persistence failure remain fail-closed.
- Added a real PostgreSQL multi-session race test: two independent database sessions attempt to consume the same challenge; exactly one commits and the other is rejected. The database is checked for one evidence row and one readiness transition.
- Added strict owner JWT claim prechecks: exact Supabase issuer, authenticated audience and role, owner subject allow-list, expiry, issued-at, optional not-before and maximum token lifetime. Claims are not treated as cryptographically verified by this precheck; the token is then sent to the Supabase Auth `/auth/v1/user` endpoint, which performs the authoritative authentication check. Returned user ID must match the signed token subject.
- Owner authorization uses an explicit configured user-ID allow-list, not user-editable metadata.
- The shared control bearer is not accepted as owner identity.
- Session revocation caveat is explicit: an access JWT may remain valid until expiry; immediate revocation is not guaranteed by the current Auth user-endpoint check. Do not represent this as instant session invalidation.
- Owner authentication fails closed when required runtime configuration is missing. The source implementation is present, but actual owned-runtime environment configuration has not been independently verified.
- FORTRESS remains the authorization policy/RBAC layer; Supabase Auth is the identity-validation layer.
- Added atomic Supabase persistence RPC proposal and adapter. The proposal remains unapplied to the connected Supabase project.

## Latest verified CI on source head `85a1e4ba7431fbb8450227488de6100913bf2ea0`

- [IZAKHONO ONE and NODE01 Control Plane](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47772249233) — PASS.
  - Full IZAKHONO ONE test suite — PASS.
  - PostgreSQL 16 disposable integration — PASS.
  - Concurrent challenge consumption across two independent PostgreSQL sessions — PASS.
- [NODE01 Architecture Invariant](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47772249307) — PASS.
- [IZAKHONO ONE Checks](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47772249376) — PASS.
- [IZAKHONO ONE Validation](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47772249351) — PASS.
- [IZAKHONO ONE Gateway Check](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47772249245) — PASS.
- Continuous Execution workflow was cancelled by a newer branch update while work was continuing; this is not a passing result and must be rerun on the final head.

## Read-only live schema review

The connected Supabase project `IZAKHONO WebStart` (`yfawrenhudjomhnglfhq`) is ACTIVE_HEALTHY. Metadata-only review of `one.node_registry` and `one.node_events` confirmed:

- RLS is enabled on both tables.
- The current metadata inventory shows primary-key constraints/indexes only; no non-internal triggers or explicit RLS policies were found in the reviewed inventory.
- `node_registry` columns include node identity, environment, capabilities, runtime version, state, health, heartbeat, revision, security posture, registration, desired workload, metadata and updated timestamp.
- `node_events` has UUID primary key with `gen_random_uuid()`, node ID, event type, optional correlation ID, JSONB payload and timestamp.
- `service_role` has SELECT/INSERT/UPDATE on `node_registry`, and INSERT only on `node_events`.
- The proposed attestation tables/RPCs are not present in the live schema. No production changes were made.
- Supabase Auth session metadata exists, but `service_role` does not have SELECT on `auth.sessions`. Do not broaden that grant. Immediate session revocation needs a separately reviewed, narrowly scoped design.
- No application rows, user records, student records, credentials, tokens or secrets were queried.



### Additional live-schema metadata checks completed 2026-12-07

- Confirmed `service_role` has schema USAGE on `one` but does not have schema CREATE; `anon` and `authenticated` have no schema USAGE.
- Confirmed RLS is enabled but not FORCE-enabled on the two existing node tables.
- Confirmed none of the seven proposed attestation RPC names currently exist in schema `one`; there are no function-signature collisions to replace.
- Confirmed no schema-specific default privileges are configured for `one`.
- The migration therefore must be applied by an appropriately privileged schema owner/admin, not by the runtime `service_role`. The proposal explicitly grants only RPC EXECUTE to `service_role` after creation; do not grant schema CREATE to the runtime role.
- These were catalog/metadata-only queries. No DDL, grants, data access or migrations were performed.

## Remaining gates before staging / production

1. Verify the actual owned runtime has the required Supabase URL, service-role secret and exact owner-ID allow-list configured without exposing secrets; confirm the owner routes fail closed when configuration is absent.
2. Decide and implement a separately reviewed immediate-revocation mechanism or formally accept the bounded access-token lifetime risk.
3. Complete full live-schema SQL/RPC compatibility review; prepare a controlled migration only after review and separate approval.
4. Provision an independent observer with real health/security/release probes. It must inspect the actual node and must not echo node-supplied booleans.
5. Validate adapter-to-RPC payloads and persistence in an isolated owned staging database.
6. Enroll an owned staging NODE01 runtime and verify real health, security, immutable release digest, restart/recovery, drain and failover.
7. Verify the owned HTTPS/TLS edge and end-to-end smoke journey.
8. Complete security review and obtain explicit release authorization.

## Safety and release posture

No production database writes or migrations, DNS changes, secret rotations, billing changes, infrastructure provisioning or deployments have been performed. PR #921 remains draft and unmerged. The source and disposable CI tests do not establish live runtime configuration, staging verification or production readiness.
