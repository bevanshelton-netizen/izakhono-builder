# IZAKHONO Resilience Operations (IRO)

IRO is a software-first recovery capability. NODE01 is a logical software identity (`software-runtime`), not a physical host. Execution and storage are adapters; no laptop or named server is part of the identity contract.

## Implemented reference components

### Signed recovery manifests

`manifest.mjs` provides:
- deterministic canonical JSON for signing;
- Ed25519 manifest signing and verification;
- explicit logical NODE identity, release, source revision, capture time and retention metadata;
- per-object SHA-256 and byte-length descriptors;
- detection of missing objects, altered payloads, invalid signatures and duplicate object identifiers;
- rejection of absolute paths, traversal segments, empty path segments, backslashes and control characters in object identifiers.

### Encrypted filesystem adapter

`encrypted-filesystem-adapter.mjs` provides a deterministic reference adapter for synthetic/non-production data:
- AES-256-GCM authenticated encryption;
- 32-byte key supplied in memory by the caller (production callers must retrieve it from an authorised secret manager);
- private directory/file creation modes where supported;
- atomic no-overwrite object publication using a temporary file and hard link;
- path traversal and symlink-directory checks;
- authenticated decryption and plaintext checksum verification.

This adapter is a reference implementation and local test substrate. It is not an independent off-site backup, managed key service, immutable vault, production restore service or proof of disaster-recovery readiness.


### IZAKHONO-owned MinIO / S3-compatible object-store adapter

`s3-compatible-object-store.mjs` is a native Node.js S3-compatible client intended for the owned MinIO service defined in `infrastructure/owned-first/docker-compose.owned.yml`. It signs S3 requests with AWS Signature Version 4, restricts object keys to safe relative paths, performs immutable conditional writes, verifies SHA-256 and size receipts, and requests S3 Object Lock COMPLIANCE retention on every uploaded object. The adapter requires a separate attestor callback; endpoint configuration and a provider label alone are not accepted as proof of storage independence.

The target bucket must be created with Object Lock enabled, credentials must be scoped to the recovery bucket, TLS must be enabled, and the attestor must independently verify the actual host, cluster, zone, access boundary and failure domain. The code has been contract-tested with a simulated S3 endpoint. No live MinIO endpoint, credentials, bucket, object-lock policy or off-site replica has been connected or verified in this repository session.

### Independently attested replicated object store

`replicated-object-store.mjs` composes two object-store adapters into a fail-closed two-domain replication contract. Each store must provide a current independence attestation with distinct provider and failure-domain identities. Writes are acknowledged only when both stores return matching digest and size receipts; reads verify integrity and can fall back to the replica when the primary is unavailable; explicit verification checks both copies. Expired attestations, shared failure domains and partial writes are rejected.

This is an integration-ready replication orchestrator, not a connected IZAKHONO storage deployment. The provider adapters and their attestations must be implemented against actual authorised storage, and the separate failure domains must be independently verified. Test fixtures use in-memory stores and do not prove off-site durability, immutability, retention or disaster recovery.

### Provider-neutral object-store contract

`object-store.mjs` defines a small adapter contract (`put`, `get`, `verify`) and validates storage receipts. The existing encrypted filesystem adapter can be wrapped by this contract; provider-specific cloud adapters are not yet connected.

### Provider-neutral key management

`key-management.mjs` defines a provider contract for generating and unwrapping 256-bit data-encryption keys. It carries encrypted data-key envelopes and key-version identifiers, and supports rotation by issuing a new key while retaining the old wrapped key for controlled re-encryption or historical restore. The included test provider is synthetic and stores test keys in process memory; it is not a production KMS. No real cloud KMS, HSM or secret manager is connected.

Production integration must use an authorised KMS/HSM, bind encryption context to the asset and purpose, restrict decrypt permissions, log key operations, define rotation/retirement policy, and retain old key versions for the approved recovery period. Plaintext data keys must remain short-lived and must never be logged or persisted.

### Integrity-gated isolated restore planning

`restore-plan.mjs` verifies a signed manifest and every supplied recovery object before producing a plan for an isolated staging target. Invalid objects block the plan. Restricted and regulated classifications require a separately governed procedure. The plan never executes a restore and is never marked approved; it enumerates separate-actor approval, target attestation, capacity, key access, schema, application, agent-policy and evidence gates.

### Approved isolated restore execution

`restore-executor.mjs` accepts only a plan-only restore plan and requires a separate actor's Ed25519-signed, plan-bound, time-limited approval. Before staging, the target adapter must attest that the target is isolated, matches the plan target ID and is not production-connected. The executor reads each object from the recovery store, rechecks its source digest and byte length, passes the verified bytes to the isolated target, and requires the target to return the expected identifier, digest and size before a second target-side verification. The mandatory named post-restore validators are `schema`, `application-health` and `agent-identity-policy`; all three must be supplied and pass before a success evidence event is appended. Duplicate validator names are rejected.

On failure after staging begins, the executor requests target cleanup and records the failure. A cleanup failure is surfaced as a distinct high-severity error. The executor never promotes to production. The target adapter must itself enforce isolation, safe path handling, atomic writes and reliable cleanup; this orchestration cannot independently prove those infrastructure properties. Validators are injected contracts: actual schema, application health and AI-agent identity/policy validators still need implementation and integration.

### Attested isolated filesystem staging adapter

`isolated-filesystem-target.mjs` provides a provider-neutral staging adapter with safe relative object paths, no-overwrite publication, digest/size checks, symlink checks and plan-scoped cleanup. It requires a caller-supplied independent attestor and rejects attestations that do not explicitly identify a separate failure domain, confirm no production connection, identify the attestor/domain, and provide a current validity window. The restore executor independently enforces the same attestation fields before staging.

This is a **staging adapter contract and local filesystem implementation**, not proof that the configured directory is physically or logically isolated from production. The caller's attestor must obtain evidence from an independent control plane and verify the actual failure domain, network boundaries, access separation and production disconnection. Local filesystem staging alone must never be represented as an independent recovery site. Cleanup tracking is in-process; production adapters must provide durable, restart-safe cleanup and independently tested isolation guarantees.

### Legacy direct restore path

The legacy `restoreRecoveryPoint` entry point is now deliberately disabled. It bypassed separate-actor approval, isolation attestation and mandatory post-restore validators. Calls fail closed without touching the target. All restore execution must go through `executeIsolatedRestore` until an equivalent controlled orchestration is implemented. Recovery-point creation remains available.

### BUILDER rollback integration

`builder-recovery-adapter.mjs` connects a BUILDER rollback request to signed-manifest verification, IRO's plan-only restore workflow, and the FORTRESS execution authorization boundary. It only permits recovery plans created by the adapter, binds the rollback to the asset/project identity and requester, requires a distinct approver, and delegates actual staging to the isolated restore executor. Its result is explicitly an isolated rollback validation; it never promotes the recovered release to production.

The adapter is provider-neutral and dependency-injected. A production host must supply authenticated FORTRESS principals, a durable evidence adapter, an independently attested isolated target, and real post-restore validators.

### FORTRESS recovery authorization boundary

`products/fortress-security/src/recovery-gate.ts` provides the FORTRESS authorization boundary for recovery reads, requests, approvals and execution. It applies tenant-scoped role permissions, requires a different principal to approve a recovery request, requires a separately approved request before execution, and writes an ALLOWED or DENIED audit event before returning an authorization result. Audit persistence failure is fail-closed. The cryptographic plan-bound approval and isolated-target attestation remain independently enforced by the IRO restore executor.

The gate is an injected integration component: the host must supply the authenticated principal and a durable FORTRESS audit store. It does not create user identities, authenticate sessions, or itself execute a restore.

### Publishing readiness to the portfolio control plane

`publish-diagnostics.mjs` sends a fresh diagnostics JSON report to the authenticated registry worker endpoint `/control-plane/recovery-status`. Configure `IRO_DIAGNOSTICS_FILE`, `IRO_CONTROL_PLANE_URL`, and `REGISTRY_TOKEN` in the trusted runner environment; never commit the token or place it in the URL. The publisher enforces HTTPS (except local test hosts), blocks redirects, checks report freshness and consistency, and fails if the control plane does not accept the report. The persistent worker stores the accepted report in D1 and serves it through `GET /control-plane/status`. This is a report transport utility, not a live adapter bootstrap: it does not create evidence or make an unconfigured storage system healthy.

### Read-only recovery readiness diagnostics

`recovery-diagnostics.mjs` runs provider-neutral checks for independently attested storage, two-domain replication identity, KMS health, signed evidence-ledger integrity, database snapshot-adapter readiness, and selected recovery-object checksums. It returns a structured `ready`, `degraded` or `unconfigured` result with per-check outcomes. A `ready` result requires all five capability groups to be configured: independent replicated storage, KMS, evidence-ledger verification, database snapshot adapter and at least one recovery point verified on both replicas. Partial configuration is `degraded`; no configured adapters is `unconfigured`. A single-copy store or a recovery point missing either replica's verification is never considered ready. It is deliberately read-only: it does not repair storage, unwrap keys, trigger restores or change recovery-point state. Providers must implement explicit health/attestation contracts; absent contracts are reported as failed checks rather than inferred healthy.

### Independently witnessed evidence checkpoints

`evidence-checkpoint.mjs` signs the current evidence-ledger head and publishes the signed sequence/hash checkpoint to a separately attested witness-store contract. It rejects a witness in the same declared failure domain as the ledger, validates witness freshness, verifies the signed ledger before publishing, enforces monotonic/idempotent checkpoints, and detects ledger truncation or replacement that conflicts with the externally witnessed head.

This is a provider-neutral contract with synthetic tests. It does not make a local ledger immutable and does not prove independent storage until a real witness service, separately controlled credentials, retention controls and its failure domain are connected and independently verified.

### Database consistency snapshot contract

`database-consistency.mjs` defines a provider-neutral snapshot orchestration contract. An adapter must begin a database-native consistent snapshot, export one or more objects, verify the export against the same snapshot and transaction identifiers, and close the snapshot session. The contract rejects empty exports, failed verification, mismatched transaction identity and invalid capture metadata. It always attempts to close the snapshot, including after export or verification failures.

This is an adapter contract, not a live database connector. Database vendors must implement and prove their own transaction/snapshot isolation semantics; no production database has been connected or tested by this reference module.

### Recovery-point catalogue

`recovery-catalog.mjs` provides a provider-neutral metadata catalogue over a repository adapter (`get`, `put`, `list`). It indexes signed recovery manifests by a deterministic SHA-256 identifier, records asset/release/revision/object metadata, supports filtering and chronological listing, and tracks controlled lifecycle states: captured, verified, quarantined, expired and retired. State changes require an actor and reason; verification and quarantine transitions enforce matching verification outcomes. Repository adapters must implement conditional create/update semantics to prevent duplicate registration and lost updates.

The catalogue stores recovery metadata, not backup payloads. Its repository adapter is an integration boundary; no production database is connected by this reference implementation.

### Signed evidence ledger

`evidence-ledger.mjs` writes JSONL evidence records with Ed25519 signatures, sequence numbers and a SHA-256 hash chain. It serialises concurrent appends within one Node.js process and refuses to append when the existing ledger fails verification. Tests cover record modification, reordering, missing leading records and wrong signing keys.

The ledger is **tamper-evident, not immutable**. A local administrator or attacker able to rewrite the entire file could truncate its tail or replace the file. Production use requires an independently protected external checkpoint (for example, signed head hashes in a separate security domain) and a storage target with enforceable retention/object-lock controls. Cross-process writers are not supported by this reference ledger.

## Run tests

Requires Node.js 22 or later. No third-party package is required.

```sh
node resilience/manifest.test.mjs
node resilience/encrypted-filesystem-adapter.test.mjs
node resilience/object-store.test.mjs
node resilience/replicated-object-store.test.mjs
node resilience/s3-compatible-object-store.test.mjs
node resilience/evidence-ledger.test.mjs
node resilience/key-management.test.mjs
node resilience/restore-plan.test.mjs
node resilience/recovery-lifecycle.test.mjs
node resilience/recovery-catalog.test.mjs
node resilience/database-consistency.test.mjs
node resilience/restore-executor.test.mjs
node resilience/builder-recovery-adapter.test.mjs
```

The GitHub Actions workflows run the recovery contract tests on changes under `resilience/`. The package script `npm run resilience:test` is the canonical complete test suite.

## API sketch

```js
import { generateKeyPairSync } from 'node:crypto';
import { createManifest, describeObject, verifyManifest } from './manifest.mjs';
import { createEncryptedFilesystemAdapter } from './encrypted-filesystem-adapter.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const payload = Buffer.from('synthetic fixture');
const object = describeObject({ objectId: 'fixtures/state.json', mediaType: 'application/json', bytes: payload });
const manifest = createManifest({
  assetId: 'example-service', sourceRevision: '0123456789abcdef0123456789abcdef01234567',
  release: 'example-1', objects: [object], retentionPolicy: 'test-only',
  signerId: 'test-signer', privateKey
});
const result = verifyManifest(manifest, { publicKey, objects: { [object.objectId]: payload } });
if (!result.valid) throw new Error(result.failures.join('; '));

// Keep this key in an approved secret manager in deployed environments.
const storage = createEncryptedFilesystemAdapter({ root: '/secure/iro-test-store', encryptionKey: Buffer.alloc(32) });
await storage.put(object.objectId, payload);
```

The example key is intentionally an in-memory placeholder for illustration only; never use a hard-coded key in production.

## Next implementation gates

1. Connect authorised owned/external object-store adapters and independently verify off-site replication.
2. Connect an authorised KMS/HSM adapter and operational key-rotation policy.
3. Protect evidence-ledger checkpoints in an independent security domain and enforce retention/object-lock controls.
4. Replace the local staging reference with an independently attested target adapter in a verified separate failure domain, and connect production-grade post-restore validators.
5. Implement database-consistency adapters and schema/application/agent-policy validation after restore.
6. Integrate recovery approval and rollback controls with BUILDER and FORTRESS, then surface portfolio status in AGENT COMMAND and ONE.
7. Run independent recovery drills with measured RPO/RTO.

Production promotion remains blocked until the relevant restore and security evidence exists. No production backups, external replication, paid resources or live recovery drills are claimed by this reference implementation.
