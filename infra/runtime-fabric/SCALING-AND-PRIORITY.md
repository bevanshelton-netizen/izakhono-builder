# IZAKHONO Runtime Fabric — Elastic Runtime Pool and Priority Scheduling

**Status:** Architecture specification; not a claim that execution capacity has been provisioned.
**Target:** 50 concurrently addressable logical runtime slots, with capacity-aware expansion beyond 50 where approved capacity exists.
**Primary requirement:** Runtime scaling must never hold up the owner's interactive work or the control plane.

## 1. Design decision

Use an elastic pool, not a rigid fleet of permanently occupied instances.

- Establish 50 logical runtime slots as the initial design target.
- Create runtime instances only when eligible work and verified capacity justify them.
- Allow the pool to grow beyond 50 when approved execution capacity, storage, network and operational headroom are available.
- Scale down idle, replaceable workers safely; never scale down the control plane, protected owner capacity, or stateful services merely to satisfy a worker target.
- A configured slot, registered node, provisioned runtime and healthy active runtime are distinct states. Report each accurately.

NODE01–NODE04 and any additional runtime identities remain IZAKHONO software identities. They are not physical machines or hostnames. Every identity must bind to separately managed execution capacity.

## 2. Priority and non-blocking policy

Scheduling classes, in descending priority:

1. **P0 — Owner interactive work:** owner commands, approvals, urgent operational actions and interactive sessions.
2. **P1 — Control-plane and security:** scheduler, identity, Fortress policy enforcement, audit, health and recovery.
3. **P2 — Production-critical workloads:** customer-facing workloads with an active service objective.
4. **P3 — Approved background builds and batch jobs.**
5. **P4 — Opportunistic experiments and low-priority maintenance.**

Mandatory protections:

- Reserve capacity for P0 and P1. Background work may not consume that reservation.
- P0 must pre-empt, pause or defer P3/P4 jobs before the owner's interactive request is queued behind them.
- Never pre-empt a stateful operation in a way that risks corruption. Use checkpoints, graceful cancellation and idempotent retry.
- Apply per-tenant and per-project concurrency limits so one workload cannot starve the rest.
- Apply weighted fair queuing within each priority class.
- Give bounded execution time and cancellation paths to every background job.
- If safe capacity is unavailable, defer low-priority work; do not oversubscribe memory, CPU, storage I/O or network to make a dashboard show more instances.
- Do not promise zero latency. The enforceable guarantee is that lower-priority work cannot consume reserved owner/control-plane capacity.

## 3. Capacity-aware scaling

The autoscaler may add workers only when all of the following are true:

- the execution environment is an approved IZAKHONO-owned or explicitly approved execution resource;
- available CPU, memory, storage, I/O and network headroom meet configured safety margins;
- the target runtime image and release digest are verified;
- Fortress policy, workload identity and secret access are ready;
- health checks and audit reporting are available;
- the scale-out action is within configured capacity and cost ceilings.

Scale-out signals may include eligible queue depth, queue age, sustained utilization and service objectives. Use hysteresis, cooldowns and maximum surge limits to avoid oscillation.

Scale-in must:
- stop new work being assigned to the selected worker;
- drain or checkpoint active jobs;
- preserve durable state outside ephemeral workers;
- verify that minimum healthy capacity and owner reservations remain satisfied;
- record the action in the audit log.

If no approved capacity is available, the autoscaler must return a clear capacity-blocked result and preserve owner priority. It must not silently switch to Vercel or another external host.

## 4. Fault tolerance and placement

- Spread replicas across independent failure domains where the approved execution environment supports them.
- Keep the control plane and its recovery path separate from ordinary application workers.
- Use health-aware routing; unhealthy or stale runtime identities receive no traffic.
- Require immutable release identity, schema compatibility and fresh health evidence before activation.
- Use externalized durable state, tested backups and restore procedures for stateful services.
- Maintain rollback to the last accepted immutable release.
- Do not count replicas as resilience if they share an unverified single failure domain.

## 5. Security boundaries

- Default-deny network and service access.
- Workload-specific identities and least-privilege permissions.
- Secrets are injected at runtime from an approved secret manager and never embedded in images, source archives or logs.
- All scheduling, scaling, deployment, approval and administrative actions are audited.
- Separate owner authority from customer/tenant entitlements.
- No worker may alter Fortress policy, owner priority or its own privilege grants.
- Require signed or otherwise independently verifiable release and runtime evidence before production promotion.

## 6. Observability and service objectives

Track at minimum:

- owner interactive queue age and response latency;
- control-plane health and reserved-capacity availability;
- queue depth and oldest-job age by priority;
- active, idle, starting, draining, failed and capacity-blocked workers;
- CPU, memory, storage, I/O and network headroom;
- scale-out/scale-in events, failures and cooldowns;
- release digest, logical runtime identity and execution-environment identity;
- backup age, restore-test status and failover status.

Alert before reserved P0/P1 headroom is breached. Automatically defer P3/P4 work before owner capacity is consumed.

## 7. Rollout gates

1. Validate scheduler policy and pre-emption/checkpoint behaviour in tests.
2. Validate Fortress identity, network policy and audit integration.
3. Validate capacity telemetry and hard resource ceilings.
4. Validate worker lifecycle and safe draining.
5. Validate owner-priority behaviour under saturation and failure injection.
6. Validate backup, restore, rollback and routing.
7. Commission a small canary pool on verified execution capacity.
8. Expand in controlled waves toward 50 active slots.
9. Permit growth beyond 50 only while all safety margins and service objectives remain satisfied.

No step may claim a runtime is active based only on configuration, repository CI, a manifest or a planned slot count. Public production status remains blocked until actual deployment, health, acceptance, security and recovery evidence is independently verified.

## 8. Current commissioning boundary

This document defines the target architecture. Repository-side validation and CI do not create runtime capacity. Actual activation requires the IZAKHONO Runtime Fabric control path, approved execution capacity, runtime binding, registry, deployment adapter, secret management and independent acceptance evidence. No external hosting fallback is implied.
