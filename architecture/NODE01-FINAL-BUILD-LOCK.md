# NODE01 Final Build Lock

**Status:** Architecture and product-boundary lock  
**Date:** 2026-12-05  
**Canonical repository:** `bevanshelton-netizen/izakhono-builder`  
**Logical platform identity:** `NODE01`

## 1. Binding identity

NODE01 IS SOFTWARE. NODE01 IS NOT PHYSICAL INFRASTRUCTURE.

NODE01 is IZAKHONO's software-defined infrastructure and control-plane platform: its logical identity, architecture, control contracts, orchestration, policy, evidence model and intellectual property. A laptop, desktop, server, VM, container, cluster, data centre or cloud account is only a replaceable execution environment. No execution environment becomes NODE01 by hosting it.

The canonical logical identity is `NODE01`; its identity type is `software-runtime`. Runtime identity and host identity MUST remain separate in code, records, telemetry, deployment evidence and documentation.

## 2. Ownership and infrastructure policy

- IZAKHONO-owned infrastructure is the first-choice execution and data plane.
- External execution environments are optional, replaceable and reversible adapters; no external host is a required identity or permanent dependency.
- Preserve verified fallbacks and portability. Avoid provider-specific coupling in core contracts.
- NODE01 and IZAKHONO retain the platform's source, architecture, control contracts and intellectual property, subject to verified repository ownership and third-party licence obligations.
- No provider may be described as approved until identity, compliance, capacity, security and operational evidence have been checked.

## 3. Locked logical architecture

The logical platform is composed of these separable layers:

1. **Identity and registry** — logical node identity, node registration, capabilities and lifecycle state.
2. **Control plane** — owner-authenticated intent, policy decisions, release authorisation and operator actions.
3. **Agent Fabric** — planning, task graph, policy gate, scheduling, bounded workers, review and evidence receipts.
4. **Execution adapters** — replaceable runtimes and providers, isolated from NODE01 identity.
5. **Persistence and evidence** — durable state, append-only audit/evidence records, task receipts, replay and recovery.
6. **Security boundary (FORTRESS)** — authentication, authorisation, least privilege, approval gates, secret handling and security evidence.
7. **Owner interface (IZAKHONO ONE)** — operator-facing control surface; it is not itself the definition or identity of NODE01.

The documented orchestration flow remains:

`Objective → Planner → Task Graph → Policy Gate → Scheduler → Agents → Review → Evidence/Receipt`

## 4. Non-negotiable invariants

- Never conflate logical NODE01 identity with a hostname, device, server, cloud account or location.
- Never report a node, workload, release, service or platform as ready/live/deployed without independent, current evidence.
- Unknown, stale, unhealthy, unauthenticated or unverified nodes fail closed and cannot receive privileged work.
- No arbitrary shell execution from an untrusted objective or task payload.
- Privileged, external, destructive, financial, data-export and production-impacting actions require explicit policy and approval controls.
- Use bounded concurrency, timeouts, cancellation, idempotency and replay-safe operations.
- Secrets are referenced by protected secret identifiers; never copy secret values into task payloads, logs, receipts or public responses.
- State changes that require audit evidence are not successful unless the durable audit record is also committed.
- A control-plane assertion alone cannot prove a workload is running.
- Student, learner, customer and other sensitive records remain outside unverified runtimes and storage.
- No production schema, credentials, DNS, billing, deployment or destructive infrastructure change is implied by this architecture lock.

## 5. Required node lifecycle and release gates

Node lifecycle:

`DISCOVERED → REGISTERED → READY → DRAINING → OFFLINE`

A node is eligible for work only when identity, authentication, freshness, health, security posture, capabilities and policy checks are all satisfied.

Release promotion is sequential and evidence-based:

1. `SOURCE VERIFIED`
2. `CONTROL READY`
3. `NODE READY`
4. `DEPLOYMENT VERIFIED`
5. `PUBLIC EDGE/TLS VERIFIED` (only where a public edge is intended)
6. `OWNED LIVE` (only when the owned runtime and all preceding evidence are independently verified)

No stage may be skipped. A failed or expired gate returns the affected component to a non-ready state.

## 6. Control-plane implementation completion criteria

The existing node-control implementation is not considered complete until all of the following are demonstrated:

- One unambiguous active HTTP listener topology; no duplicate listener or default-port collision.
- The selected active IZAKHONO ONE entrypoint exposes the node-control routes.
- Owner authentication is required for registration, listing and privileged lifecycle, workload and release operations.
- Node-specific authentication is required for heartbeat and node-originated evidence.
- Registration is explicit; unknown nodes and unknown capabilities are rejected.
- Heartbeats are freshness-bound, replay-resistant and tied to the registered logical node identity.
- Stale, unhealthy or security-unverified nodes are excluded from scheduling.
- Workload authorisation is bound to policy, node capability and approved desired state.
- Deployment verification requires fresh authenticated node-side attestation bound to the authorised release digest/revision, workload identity and health observation.
- Durable state and required audit/evidence records commit atomically or through a proven transactional outbox; persistence and audit failures fail closed.
- Operator control is authenticated, least-privilege and auditable.
- Integration tests exercise real HTTP startup, routes, authentication, invalid inputs, unknown/stale nodes, revision mismatch, attestation failure, persistence/audit failure, secret redaction and graceful shutdown.
- CI passes on the implementation branch. Test evidence is retained and tied to the exact commit.
- Docker/Compose/preflight packaging matches the chosen listener topology and is covered by tests.

## 7. Production maturity still required

The Agent Fabric production path must provide durable owned task storage/queueing, leases, append-only execution ledger, metrics/events, dead-letter and replay, authenticated operator controls, approval-bearing actions, timeout/cancellation, provider credential evidence, durable recovery and disaster-recovery testing. In-memory and local SQLite reference tests alone do not establish distributed production durability.

## 8. Current verified status at lock creation

This document locks the target architecture and completion criteria. It does not certify implementation completion.

The repository audit identified these outstanding implementation gaps:
- node-control API is not wired into the active `server.mjs` entrypoint;
- the separate gateway starts another listener and defaults to the same port;
- the current gateway does not provide an explicit node-registration route;
- deployment verification trusts control-plane state and supplied revision rather than independent node-side attestation;
- persistence and audit-event writes are separate, and audit-write failures are not consistently propagated;
- production Agent Fabric durability and authenticated operator controls remain incomplete.

Tracking issue: https://github.com/bevanshelton-netizen/izakhono-builder/issues/919  
Related source audit: https://github.com/bevanshelton-netizen/izakhono-builder/pull/918

## 9. Change-control rule

This is the binding architecture baseline for NODE01. Future implementation may add capabilities, adapters, evidence and performance improvements, but MUST preserve the identity, ownership, security, privacy, reversibility and release-gate invariants above.

Any proposed change to a binding invariant requires a documented design decision, impact analysis, security review and explicit owner approval before implementation. No implementation shortcut, hosting choice or convenience decision may silently redefine NODE01.

---

**Lock statement:** NODE01 is and remains IZAKHONO-owned software identity and control-plane IP. Execution environments are replaceable runtimes. Architecture is locked; production completion remains evidence-gated.
