# IZAKHONO AI Workforce Acceleration Engine v1

**Owner approval:** 1 January 2027  
**Target:** 4× throughput for equivalent, accepted work (<= 25% of baseline elapsed time).  
**Implementation home:** IZAKHONO Native Builder / FounderOS.

## Design

The worker executes independent native Builder plans concurrently with a bounded pool. The default global concurrency budget is four, configurable from one to sixteen with `IZAKHONO_AGENT_CONCURRENCY`. When multiple plans are active, this budget is shared between plan-level and within-plan execution so aggregate active work stays bounded. Dependency chains inside each plan remain ordered. After generation, the independent read-only validation, security and test gates can execute concurrently; packaging waits for all three. Only those explicitly approved read-only actions are eligible for within-plan parallelism. Plans that invoke shared NODE or infrastructure control-plane actions remain serial until their adapters declare and test concurrency safety.

Each plan receives a separate artifact workspace. Workers mutate only their in-memory plan and queue item; the shared JSON state and queue are persisted once after all workers settle. Step execution time, plan elapsed time, run elapsed time, parallel-plan count and serial-plan count are returned as telemetry.

## Acceptance requirements

- Independent native Builder plans demonstrably overlap.
- Steps within a dependency chain never run before their dependencies complete.
- Independent read-only Builder validation, security and test gates overlap only after their common generation dependency completes.
- Packaging waits until every required quality gate has completed.
- The combined plan and step worker pool never exceeds the configured global concurrency budget.
- A failed step blocks only its own plan.
- A waiting step preserves the waiting state and does not claim completion.
- Approval-required plans do not execute before approval.
- Shared-infrastructure plans remain serial.
- Queue and state persistence occurs after worker completion.
- Tenant isolation, FORTRESS controls, QA and production evidence gates are not weakened.
- A deliverable counts toward the 4× objective only when it passes the same acceptance criteria as its baseline.

## Operational controls

Set `IZAKHONO_AGENT_CONCURRENCY` to tune bounded concurrency (default 4, hard maximum 16). Set `IZAKHONO_AGENT_MAX_STEPS_PER_RUN` to bound work per plan execution. Keep concurrency conservative until adapter-level idempotency, cancellation, leases and durable queue semantics are proven.

## Measurement plan

Run `node autonomy/ai-agent-benchmark.mjs` in the owned runtime to compare sequential and parallel execution over the same four native website-build assignments. Both scenarios must produce the same number of accepted deliverables with every plan step completed and a portable build-result artifact present. The report includes elapsed time, speedup and whether this workload reached the 4× target. Configure sample count with `IZAKHONO_BENCHMARK_SAMPLE_COUNT` (2–8), parallel workers with `IZAKHONO_BENCHMARK_CONCURRENCY` (1–16), and the common brief with `IZAKHONO_BENCHMARK_GOAL`.

For each task class, capture baseline and accelerated median/p90 elapsed time, queue wait, execution duration, retries, accepted-deliverable rate and QA/security outcomes. One local benchmark run is evidence for that workload and environment only; do not claim 4× portfolio-wide until repeated benchmarks across representative platform and assignment classes show it.

## Current scope

This first implementation accelerates independent native Builder plans. It does not yet parallelise shared infrastructure operations or concurrent steps within a single plan. Follow-on work should add reusable artifact caching, structured worker handoffs, durable leases/retries/cancellation and parallel independent QA gates, each with race-condition and tenant-isolation tests.
