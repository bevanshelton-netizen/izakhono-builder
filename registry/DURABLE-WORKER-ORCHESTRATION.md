# Durable Worker Orchestration Contract

## Current implementation

The registry supervisor is the durable job-control plane. It uses D1-backed job, event, lease and attempt records. It is separate from the local JSON-ledger agent worker; the two must not be described as the same runtime.

- Jobs have stable IDs, source identity, worker ownership, priority, risk, dependency references and human-gate metadata.
- A worker must claim an exclusive time-limited lease before execution.
- Lease tokens are returned to the claimant; only a hash is stored.
- Heartbeats extend a still-valid lease.
- Every claim records an execution attempt and job event.
- Finishing requires current lease ownership.
- A verified result requires at least one named passing check.
- Expired low-risk, ungated work is requeued only below the retry ceiling; otherwise it fails closed.
- High-risk and human-gated jobs cannot be claimed by autonomous workers.
- The authorized `POST /workers/cancel` endpoint can cancel queued, blocked or failed jobs and records an audit event.

## Cancellation safety

A running handler may already have caused an external side effect. Deleting its lease or changing its status cannot reliably stop that side effect. Therefore this implementation deliberately rejects force-cancellation of running jobs. Running-job cancellation requires a future cooperative protocol with cancellation tokens, handler polling, bounded side-effect checkpoints and reconciliation evidence. Until that exists, a running job must finish, fail or be reconciled; it must not be represented as safely cancelled.

## Idempotency contract

Handlers receive an idempotency key and attempt number. The key must be passed to external APIs that support idempotency and used to deduplicate local side effects. Lease exclusivity prevents simultaneous claims, but does not by itself provide exactly-once execution across a crash. External side effects must remain idempotent or reconciliable.

## Human approval

High-risk operations and jobs carrying a human gate remain blocked from autonomous lease claims. Authorization must be explicit, attributable and audited before execution. Approval does not bypass role policy, security checks, financial controls or production acceptance requirements.

## Status meanings

- `queued`: eligible to be considered, subject to dependencies and policy.
- `running`: exclusively leased to a worker.
- `verified`: worker supplied named passing checks.
- `completed`: separate completion gate accepted the verified result.
- `blocked`: policy, dependency or reconciliation prevents progress.
- `failed`: execution or verification failed.
- `cancelled`: cancelled before a worker claimed execution; not proof that an in-flight side effect was stopped.

## Validation

Run `npm run registry:cancellation-test` for cancellation-state regression coverage. Existing supervisor lease and executor tests cover exclusive claims, heartbeat, finish, lease expiry, retry ceiling, human-gate rejection and verification evidence. CI must run these tests before merge.

## Operational truth

Repository code and CI checks do not prove a live worker, persistent production database, scheduled pump or external service is running. Report those only when independently observed with current runtime evidence.
