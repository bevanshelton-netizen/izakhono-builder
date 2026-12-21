# NODE01 Software Platform — Control-Plane Audit
**Audit date:** 2026-12-04  
**Repository:** `bevanshelton-netizen/izakhono-builder`  
**Audited source:** `main` at `3e1bdb045e655b85a241ed4330932685a366a962`

## 1. Identity is authoritative

The repository already contains `architecture/NODE01-IDENTITY-STANDARD.md`, which declares:

- NODE01 is software, not physical infrastructure.
- Its logical identity is `logical_node_id: NODE01`, `identity_type: software-runtime`.
- Execution environments are separately managed and replaceable.
- Runtime locators must never be overloaded as the NODE01 identity.
- The invariant applies across repositories, services, agents, workflows and documentation.

The replacement record preserves NODE01 identity across execution-environment replacement. The system-wide GitHub Actions workflow `NODE01 Architecture Invariant` enforces the identity standard. The workflow was observed successful on the audited main commit (run 47391025434). This is source/CI evidence only, not runtime or deployment evidence.

## 2. Canonical software components found

### NODE01 Agent Fabric
Location: `products/node01-agent-fabric/`

The repository contains a provider-neutral agent execution fabric with planner/task graph, policy gate, orchestrator, worker pool, capability registry, model router, tool fabric, heartbeat, recovery, SQLite task queue and evidence receipts.

The documented flow is:

`Objective → Planner → Task Graph → Policy Gate → Scheduler → Agents → Review → Evidence/Receipt`

Safety boundaries include no arbitrary shell execution from an objective, idempotency keys, bounded parallelism, approval gates for external/destructive effects, and secrets referenced by name rather than copied into task payloads.

**Important maturity boundary:** the README describes a code-level fabric. The distributed-runtime document explicitly says its reference coordinator is in-memory and that production must bind a durable task store, queue/stream, lease store, append-only execution ledger, metrics/event sink and dead-letter/replay store. The deterministic gateway is a safe reference adapter, not proof of production model-provider access. Orchestration documentation also leaves authenticated operator control, approval-bearing actions, timeouts/cancellation, provider credential evidence and durable replay/recovery as production-hardening work.

### IZAKHONO ONE owned control plane
Location: `products/izakhono-one/`

The product contains:
- A deterministic node-control state machine (`services/node-control.mjs`).
- A persistent control adapter (`services/persistent-node-control.mjs`).
- A Supabase/PostgREST store (`services/supabase-node-store.mjs`).
- A route adapter (`services/node-control-api.mjs`).
- A separate gateway file (`node-gateway.mjs`).
- Unit tests for state transitions, persistence and gateway source markers.
- An explicit node lifecycle: `DISCOVERED → REGISTERED → READY → DRAINING → OFFLINE`.
- A release promotion ladder: `SOURCE VERIFIED → CONTROL READY → NODE READY → DEPLOYMENT VERIFIED → PUBLIC EDGE/TLS VERIFIED → OWNED LIVE`.

The intended topology is `IZAKHONO CONTROL → IZAKHONO NODE → IZAKHONO ONE`. A single workstation is not the production authority. External hosting is a reversible fallback, not a required platform dependency.

## 3. Verified integration gaps — do not promote as production-ready yet

### A. Node-control routes are not wired into the active application entrypoint
- `server.mjs` does not import `services/node-control-api.mjs` or expose the node-control routes.
- `server-entry.mjs` checks for that import and deliberately exits with `SERVER_NODE_CONTROL_NOT_INTEGRATED` if it is missing.
- The package start script and production Dockerfile currently start `server.mjs` directly, not `server-entry.mjs`.
- The Dockerfile copies `server.mjs`, `services/` and `public/`, but not `node-gateway.mjs` or `server-entry.mjs`.
- The owned Compose service uses that Dockerfile and publishes port 8781.

**Result:** the persistent node-control API exists in source but is not proven to be part of the active IZAKHONO ONE runtime. The source-level gateway test checks for text markers; it does not launch the gateway and exercise real HTTP routes.

### B. Gateway listener topology needs correction and a real integration test
`node-gateway.mjs` imports `server.mjs`, then starts another HTTP listener. Both default to the same `PORT` (8781); the application and gateway also share the `HOST` environment variable. With defaults, the second listener can collide with the first. The production Dockerfile does not currently package or launch this gateway.

**Required:** choose and document one topology (single integrated server, or separate internal app and public gateway listeners), give each listener a distinct binding, package the actual entrypoint, and add an HTTP integration test proving startup, route forwarding, authentication and shutdown.

### C. Deployment verification currently trusts a control-plane report
The persistent control adapter's `recordDeployment` checks that the supplied revision matches the authorized desired revision and that the stored node health/security fields are ready. It then records `deployment.verified`. The current API does not itself demonstrate an independently authenticated node attestation that the workload is actually running that revision.

**Required:** deployment verification must be based on a fresh, authenticated node-side observation tied to the authorized release digest/revision, workload identity and health evidence. A control-plane request alone must not manufacture deployment proof.

### D. Heartbeat and security evidence need stronger semantics
The node heartbeat is token-authenticated, but the reported health and revision are accepted as strings. The control adapter does not itself verify workload probes, signed evidence, heartbeat freshness windows, replay resistance or security-posture attestation.

**Required:** bind heartbeat to node identity and a short freshness window; verify workload health and release identity; keep security posture as independently verified evidence; expire stale nodes and block scheduling/deployment to them.

### E. Persistence and audit writes must fail closed
The Supabase node store writes node state and node events separately. The persistent adapter currently ignores some event-write failures and does not consistently propagate read failures during registration. A state mutation without its required audit event must not be reported as fully successful.

**Required:** make state transition plus audit event atomic (or use a durable outbox/transactional RPC), propagate every persistence failure, and test partial-failure recovery. Confirm schema/RLS/backend-only service-role access before any production credentials are configured.

### F. Agent Fabric is not yet a demonstrated production distributed service
The repository contains useful queue, lease, recovery and worker primitives, but its own documentation keeps the production durable-store/queue, immutable ledger, authenticated control and adapter evidence as separate gates.

**Required:** define the canonical production persistence interface, durable event/receipt semantics, worker lease fencing, concurrency safety, replay/dead-letter handling, operator approval and disaster-recovery evidence. Do not equate local SQLite or in-memory tests with multi-environment production durability.

## 4. Safe execution sequence

1. Preserve the canonical NODE01 identity standard and enforce it in all CI.
2. Wire the persistent node-control contract into one unambiguous IZAKHONO ONE application topology.
3. Add real HTTP integration tests and negative authentication/authorization tests.
4. Make audit/state transitions transactional or outbox-backed.
5. Add fresh node-side release/health attestation before marking a deployment verified.
6. Complete durable Agent Fabric storage, leases, event ledger and recovery tests.
7. Run full source, unit, integration, security and container tests.
8. Bind NODE01 software to an independently verified, separately managed execution environment only after the above gates.
9. Verify owned EDGE/TLS/DNS and rollback independently before any OWNED LIVE claim.

## 5. Change and safety record

This audit is documentation only. It does not:
- alter the NODE01 identity or architecture;
- change production application code or database schemas;
- provision or bill infrastructure;
- configure credentials or secrets;
- deploy workloads, change DNS or expose public routes;
- authorize production data handling.

**Current classification:** canonical NODE01 software source located; identity invariant committed and CI-checked; control-plane implementation partially present; production route integration and independent deployment attestation not yet verified; no production-live claim.
