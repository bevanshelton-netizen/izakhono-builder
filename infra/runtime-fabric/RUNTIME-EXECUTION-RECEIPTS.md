# Runtime Execution Receipt and Acknowledgement Contract

**Status:** signed receipt verification and durable idempotent state ledger implemented; production executor, protected keys and IZAKHONO-owned durable storage integration remain unconnected.

## Purpose

The priority scheduler is plan-only. A requested start, checkpoint, release or failure is not an executed operation. Runtime Fabric may change workload state and slot accounting only after it accepts a signed executor receipt through `applyExecutionReceipt`.

## Signed receipt

Schema: `izakhono.runtime-execution-receipt/v1`.

Required payload fields:
- `operationId`: globally unique idempotency key for one requested executor operation.
- `workloadId`: stable workload identity.
- `executorId`: authenticated executor identity.
- `sequence`: strictly increasing safe integer for that workload.
- `state`: `started`, `checkpointed`, `released` or `failed`.
- `observedAt`: timestamp of the executor's observation.

The envelope carries `keyId` and an Ed25519 signature over canonical JSON. The key ID selects a public key from a protected operator-managed trust store; the receipt cannot supply its own trusted key.

A `checkpointed` receipt must additionally contain `checkpointArtifact.uri` and a lowercase SHA-256 digest. The executor is responsible for writing the artifact to durable approved storage and verifying the bytes against the digest before signing. This verifier validates the signed claim and digest format; it does not independently fetch the artifact or prove storage durability.

## State transitions

- No prior state -> `started`.
- `started` -> `checkpointed`, `released` or `failed`.
- `checkpointed` -> `started`, `released` or `failed`.
- `released` and `failed` are terminal.

Each new receipt must have a sequence greater than the last accepted sequence for that workload. An exact duplicate operation ID and receipt digest is acknowledged idempotently without reapplying state. Reusing an operation ID with different content is rejected. A different operation ID with a repeated or lower sequence is rejected.

## Durable ledger

`applyExecutionReceipt` serializes updates with an exclusive lock and writes the complete ledger through an fsynced temporary file and atomic rename. The ledger path must be on IZAKHONO-owned durable storage, access-restricted to the Runtime Fabric control-plane identity, and shared safely by all active control-plane replicas. A leftover lock after abrupt process termination intentionally fails closed and requires operator recovery.

Do not put this ledger on ephemeral CI storage or a per-replica local filesystem. Production must add protected backup, restore testing, retention and audit controls. The current file ledger is a reference implementation, not evidence those production services are connected.

## Integration gates

Before slot accounting can rely on receipts:
1. Provision and rotate trusted executor keys through Fortress-controlled secrets.
2. Authenticate executor identity and bind it to an owner-approved runtime resource.
3. Connect an IZAKHONO-owned executor that signs receipts only after observing actual operation outcomes.
4. Verify checkpoint artifacts exist in approved durable storage and match their digest before signing.
5. Place the ledger on IZAKHONO-owned durable shared storage with tested recovery and single-writer/locking guarantees.
6. Reconcile accepted receipts with scheduler intent and durable audit records.
7. Test executor loss, duplicate delivery, delayed receipts, failover, restore and contradictory acknowledgements.

This contract does not start or stop workloads. A receipt is an executor's signed acknowledgement, not a substitute for independently monitoring runtime health. No capacity is considered active merely because an operation was requested.
