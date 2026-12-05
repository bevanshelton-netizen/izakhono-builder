# NODE01 Build Status — 2026-12-06

**Release posture: SOURCE VALIDATION PASSING; NOT READY FOR PRODUCTION DEPLOYMENT.**

## Current implementation

- NODE01 remains a software-defined control/runtime platform, not physical hardware.
- IZAKHONO ONE node-control API is wired into the application server.
- Heartbeat is liveness-only and cannot assert health or release revision.
- Workload authorization and deployment verification require separately verified health and security evidence.
- Ed25519 node-key enrollment, rotation, revocation, short-lived challenge issuance and node-signed attestation verification are implemented.
- An HTTPS observer adapter verifies independently signed Ed25519 evidence, provider identity, freshness/expiry, challenge/nonce/node/workload/environment/release binding, health/security results and evidence reference/digest.
- Attestation commit is designed as one atomic database transaction that consumes the challenge, stores evidence, updates readiness and appends an audit event.
- Provider outage, missing trust configuration, stale/mismatched evidence, bad signature, replay, wrong release or unhealthy/insecure results fail closed.

## Exact source verification

Reviewed code commit: `484c3b86d3567ec45f76c9d92ad931fdd96544bb`.

- IZAKHONO ONE Validation: PASS — run 47576603437.
  - Ed25519 attestation core: PASS.
  - Supabase attestation adapter tests: PASS.
  - SQL proposal structural checks: PASS.
  - Owner-authenticated attestation API tests: PASS.
  - Signed independent provider tests: PASS.
  - End-to-end signed node + independent provider attestation: PASS.
  - HTTP integration: PASS.
- IZAKHONO ONE Checks: PASS — run 47576603429.
- NODE01 Architecture Invariant: PASS — run 47576603446.
- Continuous Execution run 47576603431 was cancelled by later branch pushes; it must be rerun on the stable final commit if required by release policy.

CI verifies source and tests only. It does not prove the database migration is valid/applied, that an independent observer is operating, or that any NODE01 workload is live.

## Live schema inspection

A fresh read-only metadata inspection of Supabase project `yfawrenhudjomhnglfhq`, schema `one`, confirmed `one.node_registry` and `one.node_events` columns used by the proposal. Attestation key/challenge/evidence tables do not exist in the live schema. No rows, secrets, or customer/student records were read.

## Not yet complete

1. The independent observer service and its real health/security probe adapters must be provisioned and tested against an owned staging node.
2. The SQL remains a proposal. It requires a disposable PostgreSQL/Supabase parse/apply test, concurrency/replay tests, audit-failure rollback test, key lifecycle tests and restart persistence verification.
3. The shared control bearer must be augmented/replaced by verified owner/operator identity and audited authorization before production.
4. A staging NODE01 must be enrolled and prove real health, security and release digest; test restart, drain, recovery and failover.
5. Public owned HTTPS/TLS edge and end-to-end smoke tests must pass.
6. Final security review and explicit production release authorization remain mandatory.

## Safety

No migration, database write, schema/grant/policy/function change, production deployment, DNS change, credential rotation, billing change or infrastructure provisioning has been performed. The PR remains draft/unmerged. No public-live/deployed claim is authorized.
