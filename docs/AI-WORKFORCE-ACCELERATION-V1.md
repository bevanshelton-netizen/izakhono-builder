# IZAKHONO AI Workforce Acceleration Engine v1

**Owner approval:** 1 January 2027  
**Target:** 4× throughput for equivalent, accepted work (<= 25% of baseline elapsed time).  
**Implementation home:** IZAKHONO Native Builder / FounderOS.

## Design

A shared scheduling primitive (`autonomy/workforce-scheduler.mjs`) provides bounded, input-order-preserving worker pools to the native Builder and J.A.R.V.I.S. supervisors. Native Builder defaults to four concurrent units per invocation, configurable from one to sixteen with `IZAKHONO_AGENT_CONCURRENCY`. When multiple plans are active, its budget is shared between plan-level and within-plan execution so aggregate active work stays bounded. J.A.R.V.I.S. defaults to four of its five allowlisted worker lanes, with an explicit cap of five. Dependency chains inside each plan remain ordered. After generation, the independent read-only validation, security and test gates can execute concurrently; packaging waits for all three. Only those explicitly approved read-only actions are eligible for within-plan parallelism. Plans that invoke shared NODE or infrastructure control-plane actions remain serial until their adapters declare and test concurrency safety.

Each plan receives a separate artifact workspace. Workers mutate only their in-memory plan and queue item; the shared JSON state and queue are persisted once after all workers settle. Step execution time, plan elapsed time, run elapsed time, parallel-plan count and serial-plan count are returned as telemetry. The Registry supervisor claims independent, dependency-ready build jobs with exclusive D1 leases before executing them through the same bounded-pool primitive (default three concurrent build jobs). J.A.R.V.I.S. and Registry retain their existing durable queue, lease, retry, evidence and owner-approval controls.

## Acceptance requirements

- Independent native Builder plans demonstrably overlap.
- Steps within a dependency chain never run before their dependencies complete.
- Independent read-only Builder validation, security and test gates overlap only after their common generation dependency completes.
- Packaging waits until every required quality gate has completed.
- Each worker invocation's combined plan and step pool never exceeds its configured concurrency budget.
- Registry build jobs are exclusively leased before concurrent execution; dependency-incomplete and high-risk/human-gated jobs remain ineligible.
- J.A.R.V.I.S. worker lanes use the same tested bounded-pool implementation and retain their allowlist and lease checks.
- A failed step blocks only its own plan.
- A waiting step preserves the waiting state and does not claim completion.
- Approval-required plans do not execute before approval.
- Shared-infrastructure plans remain serial.
- Queue and state persistence occurs after worker completion.
- Tenant isolation, FORTRESS controls, QA and production evidence gates are not weakened.
- A deliverable counts toward the 4× objective only when it passes the same acceptance criteria as its baseline.

## Operational controls

Set `IZAKHONO_AGENT_CONCURRENCY` to tune native Builder concurrency (default 4, hard maximum 16). J.A.R.V.I.S. uses `JARVIS_WORKER_CONCURRENCY` (default 4, maximum 5); Registry build execution currently defaults to 3 concurrent leased jobs. Set `IZAKHONO_AGENT_MAX_STEPS_PER_RUN` to bound work per plan execution. The Registry build-worker path additionally acquires an atomic D1-backed capacity lease in the shared `izakhono-global` scope before it claims a job. Registry worker processes that use the same D1 database and scope therefore share one capacity ceiling (default four slots); each slot is owner-token protected and expires after at most 15 minutes. This is a distributed admission gate for participating Registry workers, not yet a universal semaphore for every runtime: Native Builder's file-backed runner and J.A.R.V.I.S.'s remote task API are not yet wired to acquire this D1 lease. Do not describe the whole IZAKHONO portfolio as globally capped until those runtimes are integrated with the same owned admission endpoint and tested against the same D1-backed authority. Keep concurrency conservative until adapter-level idempotency, cancellation, leases and durable queue semantics are proven.

## Measurement plan

Run `node autonomy/ai-agent-benchmark.mjs` in the owned runtime to compare sequential and parallel execution over the same four native website-build assignments. Both scenarios must produce the same number of accepted deliverables with every plan step completed and a portable build-result artifact present. The report includes elapsed time, speedup and whether this workload reached the 4× target. Configure sample count with `IZAKHONO_BENCHMARK_SAMPLE_COUNT` (2–8), parallel workers with `IZAKHONO_BENCHMARK_CONCURRENCY` (1–16), and the common brief with `IZAKHONO_BENCHMARK_GOAL`.

For each task class, capture baseline and accelerated median/p90 elapsed time, queue wait, execution duration, retries, accepted-deliverable rate and QA/security outcomes. One local benchmark run is evidence for that workload and environment only; do not claim 4× portfolio-wide until repeated benchmarks across representative platform and assignment classes show it.

## Current scope and remaining work

The shared scheduler is now used by native Builder, J.A.R.V.I.S. and Registry's leased build-worker cycle. Independent native Builder plans and independent Registry build jobs can overlap within their respective bounded pools. J.A.R.V.I.S. runs up to four allowlisted agent lanes by default. Within-plan native Builder parallelism remains restricted to explicitly marked read-only validation, security and test gates; shared NODE/infrastructure control-plane work remains serial.

The D1-backed capacity coordinator now gives participating Registry build-worker processes one shared admission ceiling. The remaining cross-runtime work is to expose this coordinator through an authenticated internal IZAKHONO-owned admission endpoint and wire Native Builder, J.A.R.V.I.S. and other specialist worker adapters to acquire, heartbeat and release the same capacity lease without bypassing their existing durable task leases. Further work includes structured handoffs, tenant-scoped reusable artifact caching, cancellation propagation and representative per-class median/p90 benchmarks. No production deployment or portfolio-wide 4× achievement is implied by this code change.
