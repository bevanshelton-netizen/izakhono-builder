# IZAKHONO CLOUD — Capacity, ownership and production gates

## Product objective

Build an IZAKHONO-owned cloud hosting service with the customer-facing capabilities people expect from a hyperscaler/VPS provider: virtual servers, images, private networking, firewall policy, storage, snapshots, public IPs, API access, usage metering, customer projects and a self-service console.

IZAKHONO owns the control plane, product, source, identity, customer contracts, pricing, API, release process and data authority. Physical execution capacity must also be IZAKHONO-owned before the service is marketed as an owned compute provider. No Hetzner account, API, brand, control plane or paid resource is required by this architecture.

## Identity boundary

- NODE01–NODE04 remain IZAKHONO logical software/runtime identities.
- A cloud compute host is separate physical or virtual infrastructure.
- A customer VM is a tenant workload created on an approved execution host.
- A provider adapter is replaceable capacity, never the source of truth.
- The control plane must never describe a logical NODE identity as physical hardware.

## Target architecture

```
Customer Console / API
        |
IZAKHONO CLOUD Control Plane
  identity • projects • quotas
  orders • operations • audit
        |
IZAKHONO FORTRESS policy boundary
        |
Scheduler / Placement / Capacity Ledger
        |
  +-----+-----+-----+-----+
  |     |     |     |     |
Host A Host B Host C Host D ... owned host pool
  |     |     |     |
KVM/QEMU + cloud-init + host agent
        |
Private networks • firewall • IPAM
        |
Replicated block/object storage + snapshots
        |
IZAKHONO EDGE • DNS • TLS • monitoring
```

The host pool is a separate execution fleet. NODE01–NODE04 are not names for these physical servers. Target capacity is N+3 redundancy across independent failure domains; the exact host count, usable capacity and quorum must be calculated from actual workloads and verified hardware, not inferred from this diagram.

## Cloud service modules

1. **Compute:** immutable images, approved CPU/RAM/disk profiles, create/stop/reboot/resize/delete lifecycle, console access and metadata.
2. **Placement:** live host inventory, capacity reservations, region/zone affinity, anti-affinity, draining, health-aware scheduling and recovery.
3. **Network:** tenant-isolated private networks, subnet/IPAM, IPv4/IPv6 allocation, security groups/firewall and controlled public ingress.
4. **Storage:** durable block volumes, attachment, snapshots, object storage, replication, backup and tested restore.
5. **Image service:** immutable image catalogue, checksums, signatures, provenance and vulnerability scanning.
6. **Edge:** owned ingress, load balancing, TLS automation, DNS verification and fail-closed routing.
7. **Identity/security:** FORTRESS policy, short-lived scoped credentials, secrets vault, MFA, audit and host-agent mutual authentication.
8. **Billing:** metering, quotas, price catalogue, invoices, payment collection and suspension/grace policy. Payment integration is not activated without owner approval.
9. **Operations:** metrics, logs, alerting, status, support workflows, maintenance windows and disaster recovery.
10. **Customer experience:** self-service console, API keys, usage, invoices, docs and support.

## Build and activation sequence

### A. Software-only work — no infrastructure spend
- Control plane, tenant isolation, quotas, API contracts and audit.
- Native HOST HTTP API and PostgreSQL repository.
- Durable operation queue, leases, retry handling and worker runner.
- Customer console and mock provider tests.
- Host-agent protocol, scheduler contracts, capacity accounting and deployment receipts.
- Security, migration, backup/restore and acceptance tests.

Mock providers are simulations only. They must not be presented as real virtual machines or customer capacity.

### B. Owned HOST activation — requires verified execution hardware
- Verify the actual IZAKHONO-controlled host, CPU/RAM/NVMe, ECC, firmware, power, cooling, physical access and network links.
- Install and harden Linux, KVM/QEMU, libvirt, cloud-init, host agent and FORTRESS controls.
- Deploy PostgreSQL with encrypted backups and tested point-in-time recovery.
- Bind host identity separately from NODE software identity.
- Run private, isolated provisioning and destructive-operation tests.
- Keep customer/public traffic disabled until acceptance evidence passes.

### C. Multi-host cloud — requires additional owned capacity
- Add separate fault-domain hosts and capacity reservations.
- Verify placement, host loss, agent compromise, maintenance/drain and recovery.
- Provide replicated storage, network isolation, public IP allocation, edge routing and DDoS strategy.
- Demonstrate N+3 service capacity and recoverability using real workloads.
- Publish only capacity, regions and service levels supported by measured evidence.

### D. Commercial launch — requires explicit approval
- Finalise plans, metering, customer terms, acceptable-use policy, privacy, support and incident response.
- Connect the approved payment gateway and reconcile payment events with the internal usage ledger.
- Open customer onboarding only after security review, restore test, capacity certification and owner release approval.

## Non-negotiable gates

- No paid infrastructure, equipment orders, colocation, carrier contract or provider purchase without explicit cost approval.
- No production DNS, MX, nameserver, firewall or route changes without verified authority and an approved change plan.
- No customer compute is created unless a real approved executor and schedulable host are available.
- No VM is marked running until the host agent returns verified runtime evidence.
- No volume is advertised as durable without replication/backup and restore evidence.
- No high availability or N+3 claim until failure-domain tests pass.
- No production service-level promise until it is measured.
- Keep the external fallback reversible; do not make an external host the source of truth.

## Current evidence boundary

The repository contains a working software foundation, PostgreSQL schema/repository, native HOST HTTP adapter, mock provider and CI tests. The native API is not yet wired to a verified running IZAKHONO HOST process. The Contabo inventory in the existing runtime fabric is marked `PROVISIONABLE`, not provisioned; it is an optional external fallback, not owned compute capacity. Repository files, CI runners and mock adapters do not prove data-centre capacity or live cloud service.

**Current status: software engineering in progress; real compute capacity and production activation are blocked pending verified IZAKHONO-owned execution hardware and the gates above.**
