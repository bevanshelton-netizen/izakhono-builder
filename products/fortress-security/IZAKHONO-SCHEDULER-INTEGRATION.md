# FORTRESS — IZAKHONO Scheduler Integration

FORTRESS uses the existing IZAKHONO Scheduler as the recurrence and run-queue authority. The scheduler owns job due-state and run IDs; the FORTRESS assurance service owns security state, evidence, tenant authorization and cycle progression.

## Worker contract

For each claimed scheduler run, the owned worker calls `runFortressAssuranceScheduledJob(service, assessor, input, authenticate)` with:

- `tenantId`: tenant derived from the authenticated job envelope, never from an untrusted prompt.
- `cycleId`: the current tenant cycle identifier.
- `runId`: the immutable IZAKHONO Scheduler run identifier.
- `now`: optional trusted scheduler timestamp.

The adapter requires an injected trusted scheduler-run authenticator to validate the job envelope and return an active `ASSURANCE_WORKER` principal scoped to that tenant. It does not trust tenant IDs or worker roles supplied by an unverified prompt. The role can read, assess, update evidence and advance; it cannot accept risk. Only an authenticated OWNER can approve residual risk. GUARDIAN uses its separate Ed25519-signed signal path.

## One bounded layer per run

Each invocation performs no more than one layer assessment. It asks the injected assessor to inspect and test the current layer, then:

1. records the evidence and findings;
2. marks the layer BLOCKED when findings remain open, in progress, or await owner risk acceptance;
3. marks the layer VERIFIED only when inspection, test and passing retest evidence satisfy FORTRESS rules;
4. advances one layer after successful verification; and
5. after layer 12, persists completion and starts the next cycle at layer 1.

A later scheduled invocation retries a blocked layer. No automatic remediation, destructive testing, risk acceptance, or production configuration changes are performed by the scheduler adapter.

## Activation boundary

This document is an integration contract, not a live scheduled job. An IZAKHONO owner must configure the recurrence in the existing Scheduler, bind the job to an authenticated tenant-aware worker on the IZAKHONO-owned runtime, inject the trusted assessment provider and database/key providers, and verify run completion and audit evidence. Do not mark the schedule active until its worker, persistence, recovery and security gates pass.
