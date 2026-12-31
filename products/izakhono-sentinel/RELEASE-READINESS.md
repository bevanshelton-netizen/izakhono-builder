# IZAKHONO SENTINEL — Release Readiness

**Current release class:** verified development build; not production deployed.

## Verified in source and CI

- Logical software identities NODE01–NODE04 are independent of runtime host identifiers.
- Read-only HTTP(S) probes are restricted to explicitly configured targets; redirects are not followed.
- Runtime agent is outbound-only and reports a strict operational-metrics allowlist; client and server reject negative, boolean, NaN and infinite metric values.
- Per-node enrolment issues random credentials; only SHA-256 token hashes are stored. Credential state directories reject symlinks, credential files must not be group/world-readable, temporary writes refuse symlink targets, and malformed credential/replay records fail closed.
- Reports are HMAC-SHA256 signed over the exact request body, timestamp and nonce.
- Five-minute timestamp window and persistent nonce replay protection are enforced.
- Re-enrolment rotates a node credential; operator-authenticated revocation is available.
- Local evidence journal is hash chained and now supports end-to-end integrity verification and tamper detection; the authenticated verification endpoint returns chain status without exposing event payloads. Writes are serialized and refused after integrity failure. Optional FORTRESS and IZAKHONO DATA adapters are injected by the owner runtime.
- PostgreSQL adapter uses tenant context and row-level security policies.
- Production startup is blocked unless an owner-authorized data adapter is attached and a private, non-temporary state directory is validated.
- Read-only IZAKHONO ONE node/service registry bridge is implemented; validated evidence flows into SENTINEL's node state, evidence journal and incident lifecycle. Node jobs are not invoked.
- In-app incident notification adapter is implemented with deterministic idempotency and deferred-delivery evidence; actual delivery requires the owner runtime to inject its notification callback. The operator console displays the authenticated evidence-chain verification result.
- No remote shell, arbitrary command execution or silent infrastructure mutation.

## CI evidence

GitHub Actions run 53002378272 completed successfully for commit 74c4c7da4272bc528b945ffd6bdc5ac986940c7c. Compilation passed and **94 unit tests passed**, including full-chain evidence verification, tamper detection, refusal to append to a corrupted journal, credential-state symlink/permission protections, and fail-closed handling of malformed credential and replay records.

## Production gates still open

1. The IZAKHONO owner runtime must inject its already-authorized RPC callable and IZAKHONO ONE notification callback into `sentinel.ingest_owned_runtime(...)` on an approved schedule, and call `initialize_owned_runtime(...)` with its authorized PostgreSQL connection and tenant identity.
2. Apply migrations/001_sentinel_evidence.sql through IZAKHONO DATA's approved migration process, using a dedicated non-superuser role; verify row-level security and tenant isolation against a real database.
3. Supply the durable state directory and confirm backup, restore and journal-integrity verification.
4. Deliver agent tokens through IZAKHONO VAULT (or its approved secret-injection boundary); test enrolment, rotation, revocation and recovery in a non-production environment.
5. Add only confirmed IZAKHONO-owned service health endpoints to the target inventory. The current owner config intentionally has no active probes because endpoint ownership and health paths have not been verified.
6. Deploy through IZAKHONO HOST/DEPLOYER, then verify authenticated console access, telemetry, alerts and recovery from the live runtime.

## Release decision

Do not advertise this build as live monitoring or production-ready until every production gate above has evidence. The implementation is committed and CI-tested; database attachment, migration execution, VAULT delivery and live deployment have not been evidenced by this repository build.