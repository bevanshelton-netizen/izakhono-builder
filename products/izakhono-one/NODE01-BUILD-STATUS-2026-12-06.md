# NODE01 Build Status — 2026-12-07

**Release posture: CODE AND DISPOSABLE-POSTGRES VALIDATION PASS; LIVE STAGING AND PRODUCTION GATES REMAIN CLOSED.**

## Canonical identity

- NODE01 is IZAKHONO's software-defined infrastructure/control-plane platform and IP.
- NODE01 is software, not physical hardware.
- Physical hosts, VMs and clouds are replaceable execution environments.
- Repository: bevanshelton-netizen/izakhono-builder.
- Active PR: [#921 — Integrate NODE01 node-control routes into IZAKHONO ONE](https://github.com/bevanshelton-netizen/izakhono-builder/pull/921).
- PR state: OPEN, DRAFT, UNMERGED.
- Branch: feature/node01-control-api-integration-2026-12-05.
- Latest fully tested code head: 0d1671f9d0580455ae597cefad7ad295215f1628.

## Implemented controls

- IZAKHONO ONE node-control API routes are integrated.
- Heartbeats prove liveness only; they cannot self-certify health, security posture or release revision.
- Workload authorization and readiness require independently corroborated health and security evidence.
- Ed25519 node-key enrollment, rotation, revocation, short-lived one-time challenges and signed attestation verification are implemented.
- The HTTPS observer adapter verifies signed provider evidence, provider identity, freshness/expiry and exact challenge, nonce, node, workload, environment, release and statement-digest bindings.
- Attestation persistence is designed as an atomic transaction: consume challenge, record evidence, update readiness and append audit event.
- Missing identity, missing observer, stale/mismatched evidence, invalid signature, replay, wrong release, or audit/persistence failure remain fail-closed.
- A true PostgreSQL multi-session race test proves that two independent sessions cannot consume the same challenge: exactly one commits, the other is rejected, and one evidence receipt/readiness transition remains.
- Owner JWT prechecks enforce exact Supabase issuer, authenticated audience/role, explicit owner subject allow-list, expiry, issued-at, optional not-before, session UUID and configurable maximum token lifetime.
- Supabase Auth GET /auth/v1/user performs authoritative token/user validation; returned user ID must match the signed token subject.
- Owner administration additionally requires a live Supabase session check. The signed session_id is checked against auth.sessions through a narrow boolean RPC. It verifies matching user ID, row existence, not_after, and optional inactivity timeout.
- Supabase documents that session rows are removed on sign-out, while access JWTs otherwise remain valid until expiry. This additional check closes that gap specifically for NODE01 owner-admin requests. [Session documentation](https://supabase.com/docs/guides/auth/sessions) [Sign-out documentation](https://supabase.com/docs/guides/auth/signout)
- The session RPC is SECURITY DEFINER, pinned to pg_catalog, returns only a boolean, and is executable only by service_role. Runtime service_role receives no direct SELECT grant on auth.sessions.
- The migration proposal requires a privileged schema owner/admin with SELECT on auth.sessions; it does not grant schema CREATE or direct Auth-table access to runtime service_role.
- IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS is mandatory and must be explicitly set to the actual Supabase Auth inactivity-timeout setting (use 0 only if inactivity timeout is disabled). Missing or invalid value fails closed.
- Owner callback requires session_verified === true; a verified identity without active-session verification is rejected.
- FORTRESS remains the authorization policy/RBAC layer; Supabase Auth validates identity and the active session.
- No user-editable metadata is trusted for owner privileges.

## Latest exact-head CI — all six PASS

All six applicable workflows passed on 0d1671f9d0580455ae597cefad7ad295215f1628:

- [IZAKHONO ONE and NODE01 Control Plane](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47773594575) — PASS.
  - Full IZAKHONO ONE suite — PASS.
  - PostgreSQL 16 disposable fixture and migration proposal apply — PASS.
  - Active, signed-out/missing, mismatched-user, expired and idle-expired session cases — PASS.
  - No direct service_role access to auth.sessions; narrowly scoped RPC permissions and definer-owner privilege checks — PASS.
  - Audit rollback, key lifecycle, replay denial and concurrent two-session challenge consumption — PASS.
- [NODE01 Architecture Invariant](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47773594557) — PASS.
- [IZAKHONO ONE Checks](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47773594516) — PASS.
- [IZAKHONO ONE Validation](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47773594554) — PASS.
- [IZAKHONO ONE Gateway Check](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47773594589) — PASS.
- [IZAKHONO Continuous Execution](https://github.com/bevanshelton-netizen/izakhono-builder/actions/runs/47773594489) — PASS.

These results prove source and disposable PostgreSQL behavior. They do not prove that the proposed SQL has been applied to live Supabase or that a real NODE01 runtime/observer is deployed.

## Read-only live schema review

Connected Supabase project IZAKHONO WebStart (yfawrenhudjomhnglfhq) is ACTIVE_HEALTHY. Metadata-only review confirmed:

- auth.sessions has UUID id and user_id, not_after, and refreshed_at columns.
- postgres can read auth.sessions; runtime service_role cannot SELECT it directly.
- service_role has schema USAGE but not CREATE on one; anon and authenticated have no schema USAGE on one.
- RLS is enabled on one.node_registry and one.node_events; neither is FORCE RLS.
- Only primary-key constraints/indexes in the inspected node-table inventory; no non-internal triggers or explicit policies found.
- service_role has SELECT/INSERT/UPDATE on node_registry and INSERT only on node_events.
- No schema-specific default privileges or function-name/signature collisions for the proposed attestation RPCs were found.
- No application/user/student rows, credentials, tokens or secrets were queried. No DDL, grants, data writes or migrations were performed.

## Remaining gates

1. Verify the owned runtime has SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IZAKHONO_OWNER_USER_IDS, IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS and any selected maximum-token-age setting configured correctly without exposing secrets.
2. Verify the actual Supabase Auth inactivity-timeout setting and mirror it exactly in the required runtime setting.
3. Complete final live-schema migration review; obtain separate approval before any schema-owner migration.
4. Provision an independent observer with real health/security/release probes. It must inspect the actual node and must not echo node-supplied booleans.
5. Validate adapter/RPC persistence in isolated owned staging.
6. Enroll an owned staging NODE01 runtime and verify real health, security, immutable release digest, restart/recovery, drain and failover.
7. Verify the owned HTTPS/TLS edge and end-to-end smoke.
8. Complete security review and obtain explicit release authorization.

## Safety and release posture

No production database writes or migrations, DNS changes, secret rotations, billing changes, infrastructure provisioning or deployments have been performed. PR #921 remains draft and unmerged. NODE01 is not declared live, launched, deployed or production-ready.
