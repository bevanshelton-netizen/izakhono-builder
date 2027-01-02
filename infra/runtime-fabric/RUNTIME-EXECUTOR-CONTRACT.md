# Runtime Capacity Attestation and Executor Contract

**Status:** contract specification; not connected to a live runtime executor.

## Purpose

Connect the plan-only priority scheduler to trustworthy, measured capacity without confusing logical software NODE identities with the execution resources that supply compute. The 50-slot pool is a design target, not a statement of active capacity.

## Capacity evidence

The canonical payload is `runtime-capacity-telemetry.schema.json`.

A valid capacity record must:

1. Identify NODE01–NODE04 as the logical software identity.
2. Identify the separately approved execution resource and its owner-approved binding.
3. Report a measured `totalSlots` and `availableSlots` for a versioned workload slot profile. CPU count, RAM, disk, a heartbeat, CI runner count, or configured pool size alone do not establish schedulable slots.
4. Include observation and expiry timestamps. Reject expired, future-dated, internally inconsistent, or stale records.
5. Carry an HMAC-SHA256 attestation verified using a Fortress-managed key reference. Never put key material in the payload, source control, logs, or user-facing chat.
6. Match an approved binding whose authority, resource identity, role and health evidence are current.

The verifier must reject unknown schema versions, unapproved bindings, signature mismatch, replayed measurement IDs, negative or impossible slot counts, and telemetry where `availableSlots > totalSlots`. Verification failure means **WAITING / CAPACITY_UNVERIFIED**, never a guessed default.

## Planner integration

- Feed only verified `totalSlots` to `planPrioritySchedule`.
- Reconcile the observed running-task set against the same resource and slot profile.
- Treat the scheduler output as a plan. `start` is a request, not proof of a started workload.
- Treat `preempt` as a checkpoint request. Do not count its slot as free until a separately authenticated executor acknowledgement confirms durable checkpoint and release.
- Re-read capacity and running state before applying a plan; discard plans based on stale observations.
- Apply idempotency keys to every start, checkpoint, release and acknowledgement operation.

## Runtime executor interface

The IZAKHONO-owned executor must expose equivalent operations:

| Operation | Required behaviour |
|---|---|
| `inspectCapacity` | Return fresh, attested capacity telemetry and binding identity. |
| `listRunning` | Return task IDs, priority, slot profile, checkpointability and durable-state reference. |
| `start` | Start only an approved workload artifact; return a unique execution ID and observed state. |
| `checkpoint` | Persist a recoverable checkpoint and return a signed acknowledgement. |
| `release` | Release only after checkpoint acknowledgement or successful completion. |
| `inspectExecution` | Return execution identity, health, release digest and current state. |
| `drain` | Stop new assignments, finish/checkpoint work, then report drained. |

Every mutating operation must be authenticated, authorized by FORTRESS, audited, idempotent and bound to an approved execution resource. A timeout or ambiguous response is **unknown**, not success; reconcile actual runtime state before retrying.

## Owner-work protection

P0 owner-interactive and P1 control-plane/security reservations remain protected from P2–P4 work. Background workloads cannot borrow those reservations. Owner work must not be held up by best-effort jobs: checkpointable lower-priority work may be asked to yield, but its capacity is not reused before acknowledgement. If no safe slot is available, return a clear waiting state rather than oversubscribing.

## Fail-closed conditions

Do not apply a plan when capacity telemetry is absent, stale, unauthenticated or inconsistent; the execution binding is not approved/healthy; the runtime executor is unavailable; the workload artifact is not verified; or checkpoint/restore durability is unproven. Do not auto-purchase capacity or silently fall back to an unapproved external provider.

## Acceptance gates

Before enabling automatic plan application, test signature verification and replay rejection; stale telemetry; binding revocation; concurrent plan races; idempotent retries; checkpoint failure; executor crash during start/release; durable restore; owner/control-plane saturation; scale-in/drain; audit completeness; and recovery after control-plane restart.

**Current truth:** this contract and schema define the next integration boundary. They do not provision capacity, authenticate a live resource, connect an executor, or activate the 50-slot target.
