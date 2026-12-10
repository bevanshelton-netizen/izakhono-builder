# IZAKHONO SOFTWARE-DEFINED INFRASTRUCTURE
## The hardware-minimisation programme

**Owner:** IZAKHONO Africa (Pty) Ltd  
**Programme:** IZAKHONO CLOUD + IZAKHONO FABRIC + FORTRESS  
**Status:** Architecture and protocol implementation in progress. This document is a target design, not a claim of live capacity.

## Mission

Make infrastructure a software capability rather than a collection of customer-owned appliances.

A customer should request a secure workload, data service, network, storage class or application endpoint. IZAKHONO software should decide how to compose available resources, enforce isolation, schedule the workload, observe it, recover it and account for consumption.

The product promise is **less dedicated hardware, fewer proprietary appliances, higher utilisation, portable workloads and software-controlled operations**.

Software does not eliminate the physical substrate: computation still requires processors, memory, storage, electricity and network links. IZAKHONO's innovation is to pool and virtualise those resources, reduce idle capacity and replace specialised boxes with software where technically and economically sound.

## Product layers

1. **IZAKHONO CLOUD — control plane:** identity, tenant/project boundaries, APIs, desired state, policy, quotas, audit, scheduling, usage and customer console.
2. **IZAKHONO FABRIC — execution abstraction:** one workload contract for virtual machines, containers and WebAssembly workloads; host-agent attestation; desired-state reconciliation; verified execution receipts.
3. **FORTRESS — trust and security plane:** policy enforcement, identity, signed agent evidence, secrets references, image provenance, isolation checks, vulnerability controls and incident response.
4. **Software-defined network:** tenant overlays, virtual subnets, policy-based segmentation, service discovery, software routing and controlled ingress/egress.
5. **Software-defined storage:** virtual block/object/file interfaces, encryption, snapshots, replication policies, placement and verified restore.
6. **IZAKHONO EDGE:** software ingress, reverse proxy, load balancing, TLS lifecycle, caching and traffic policy.
7. **Automation and recovery:** declarative state, queue workers, health checks, rescheduling, backup orchestration and audited recovery.
8. **Resource intelligence:** workload profiling, bin-packing, power-aware placement, capacity forecasts and cost/performance optimisation.

## How we reduce dedicated hardware

| Traditional dedicated component | Software-defined alternative | Physical dependency that remains |
|---|---|---|
| One server per application | Shared VM/container/WASM pool | General-purpose compute hosts |
| Dedicated load balancer appliance | Software proxy and load balancer | Network interfaces and links |
| Separate firewall appliance per segment | Host and network policy enforcement | Host/network substrate |
| Dedicated storage controller | Software storage control and replication | Drives, controllers and network |
| Per-customer VPN appliance | Encrypted software overlay | Endpoints and connectivity |
| Separate deployment server | Declarative control plane and workers | A place to run the workers |
| Dedicated monitoring appliance | Central telemetry and agents | Collectors and storage capacity |
| Fixed-purpose edge appliance | Software edge services on pooled compute | Edge nodes and connectivity |

Not every workload should be virtualised. High-performance databases, GPUs, deterministic real-time systems, specialised accelerators and safety-critical workloads may need dedicated or passthrough resources. The scheduler must choose based on measured performance, security and cost—not ideology.

## Execution modes

- **WASM:** lightweight, portable, constrained execution for suitable stateless and extension workloads.
- **Containers:** fast startup and high density for compatible Linux workloads; use kernel isolation and policy boundaries.
- **Virtual machines:** stronger guest-kernel separation and support for arbitrary operating systems; KVM/QEMU or another reviewed hypervisor remains an execution mechanism, not the customer-facing product.
- **Bare-metal/passthrough:** exception path for workloads that demonstrably need direct hardware access.

The same API and desired-state model should hide execution differences while exposing honest capability and isolation guarantees.

## Resource-pooling principles

- Pack workloads to improve utilisation while retaining reserved headroom.
- Enforce CPU, memory, disk, I/O and network quotas; prevent noisy-neighbour exhaustion.
- Keep tenant boundaries in the control plane and enforce them again at the host/network/storage layers.
- Use anti-affinity and failure domains for availability; never claim redundancy that is not physically present.
- Separate control-plane state from execution hosts. A host is replaceable; customer identity, policy, workload declarations and audit history remain under IZAKHONO authority.
- Make every host agent authenticated, attested, least-privileged, upgradeable and revocable.
- Treat image digests, agent receipts, backups and restore tests as evidence—not marketing statements.

## Software-first engineering already in this branch

- Provider-neutral control plane and PostgreSQL persistence.
- Durable operation queue with leases, retries and idempotency.
- Host registry, health-aware placement and transactional capacity reservations.
- Native private HOST API and owner-scoped credential management.
- **New IZAKHONO FABRIC contract:** workload kinds, immutable image digest, resource vector, secret references, agent attestation, verified execution receipt and fail-closed validation.
- Deterministic mock-based tests; no live host execution is implied.

The FABRIC protocol currently defines the trust boundary and injectable interfaces. A production transport, cryptographic key lifecycle, host agent, kernel/hypervisor integration and real isolation tests are still required.

## Build sequence

### Phase 1 — software core (no infrastructure spend)
1. Finish CI validation for cloud control plane, host registry/scheduler, API and FABRIC protocol.
2. Implement declarative workload API and state reconciliation.
3. Add host-agent reference implementation with signed challenge/response and key revocation.
4. Add local developer simulator that can exercise VM/container/WASM lifecycle contracts without claiming real VMs.
5. Add policy hooks for FORTRESS and security test fixtures.

### Phase 2 — software-defined services
1. Virtual network/IPAM and network policy APIs.
2. Storage abstraction with snapshots and restore workflows.
3. Image catalogue, digest verification, provenance and scanning.
4. Software ingress, TLS and load balancing.
5. Metrics, logs, event stream and usage ledger.

### Phase 3 — verified execution
1. Inventory only real, authorised execution hardware; do not reinterpret NODE01 as a physical host.
2. Verify CPU virtualisation support, RAM, storage health, NICs, firmware, power, cooling and network.
3. Run an isolated lab agent and hypervisor/container/WASM tests.
4. Prove tenant isolation, resource ceilings, host compromise containment and recovery.
5. Add owned hosts only after cost, operational and capacity approval.

### Phase 4 — distributed fabric
1. Multi-host scheduling across independent failure domains.
2. Replicated storage and network resilience.
3. Edge nodes and geographically distributed execution.
4. Workload migration and recovery, subject to compatibility and downtime constraints.
5. Measure utilisation, power, performance and recovery under fault injection.

### Phase 5 — commercial service
Publish only the capabilities, locations, capacity, availability and service levels proven by test evidence. Payment, public onboarding, public DNS and customer workload activation require explicit owner release approval.

## Hard limits and safety

- No software can create physical compute capacity from nothing.
- No virtualisation mode is automatically secure; isolation depends on implementation, configuration, patching and verification.
- Containers share a host kernel; use VMs or stronger boundaries where threat models require them.
- WASM is not a universal replacement for operating systems or arbitrary server workloads.
- Replication and backups consume real storage, bandwidth and power.
- N+3, high availability, DDoS resilience and 24/7 service claims require measured infrastructure and operational evidence.
- No purchases, paid resource creation, production DNS/firewall changes or external hosting commitments without explicit approval.

## North-star outcome

IZAKHONO becomes the software owner and orchestrator of a portable computing fabric. Customers consume secure compute, network and storage services through IZAKHONO software; the underlying execution resources are pooled, abstracted, replaceable and progressively optimised. The customer buys outcomes and capacity—not a specific server brand.


## Universal Resource Engine — software-first allocation core

The branch now includes a deterministic resource planning and reservation core:

- Plans mixed workload demand against verified, recently heartbeating hosts.
- Uses CPU, memory and disk capacity together; rejects stale, unverified, unhealthy or capability-incompatible hosts.
- Supports region constraints, host anti-affinity and failure-domain spreading for placement groups.
- Orders larger demands first to reduce avoidable fragmentation, then uses a best-fit score for remaining capacity.
- Creates reservations transactionally in the ledger; an incomplete plan is rejected as a whole rather than partially reserving capacity.
- Supports explicit held → committed or held → released transitions; release is idempotent and committed reservations cannot be silently released.
- Includes a serial in-memory ledger for deterministic contract tests. This is a test adapter, not durable production storage; the PostgreSQL-backed transactional ledger remains the production integration task.

The resource engine is a control-plane scheduler, not a hypervisor. It allocates declared capacity only; it does not create CPU, RAM, disks, power or bandwidth. The next integration gate is to connect reservation transactions to the existing PostgreSQL host scheduler and then bind verified FABRIC receipts to committed reservations. No real workload execution is enabled by this module.

## Software-defined network and IPAM core

The branch now also includes an IPv4 tenant-network control module that can replace parts of dedicated router/firewall appliances in software:

- Validates IPv4 CIDR ranges and rejects overlapping network allocations within a region.
- Allocates and releases tenant IP leases within project scope.
- Applies ordered ingress/egress policy rules with explicit default-deny behavior.
- Evaluates packet intents against protocol, remote CIDR and destination-port constraints.
- Enforces organization/project scope for network and lease operations.

This is a deterministic software control-plane model with in-memory state. It is not a virtual switch, packet filter, router, tunnel, or live dataplane. The production integration must compile policies into a verified host dataplane (for example, an approved Linux networking backend), test isolation between tenants, and keep a fail-closed policy during reconciliation. IPv6, routing, NAT, public ingress and multi-region overlays remain separate engineering work.

## Software-defined storage and virtual volume core

The branch now includes a provider-neutral storage control module:

- Declares tenant-scoped virtual volumes with standard, SSD and archive classes.
- Enforces project volume-count, aggregate-capacity and allowed-class quotas before provisioning.
- Tracks lifecycle states and isolates volume listing, snapshot, restore and deletion by organization/project.
- Creates snapshots with immutable identifiers and requires SHA-256 integrity metadata from the backend before marking them available.
- Restores only into an available same-project target volume that is at least as large as the source snapshot.
- Supports explicit snapshot and volume deletion with state checks and retry-safe handling of already-deleted records.
- Uses a backend interface so the control plane is not coupled to one storage vendor.

The current tests use a fake metadata backend. No bytes are persisted and no physical disk, object store, encryption-at-rest mechanism, replication, deduplication, block protocol or restore operation is actually provided by this test adapter. The production milestone is a durable PostgreSQL metadata repository plus a reviewed storage backend with encryption-key custody, checksummed data paths, snapshot consistency, retention controls, capacity accounting, backup immutability and scheduled restore drills. The service must never advertise encrypted or replicated storage until the backend proves those properties.
