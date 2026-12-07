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
