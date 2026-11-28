# IZAKHONO CLOUD — Platform Foundation V1

**Status:** Architecture baseline — designed, not yet implemented or operational  
**Owner:** IZAKHONO AFRICA (PTY) LTD  
**Strategic position:** African-owned cloud infrastructure and platform services, built for Africa and the world.

## 1. Executive decision

IZAKHONO will build and operate its own cloud platform under the working product name **IZAKHONO CLOUD**. The objective is to create an independently controlled infrastructure business rather than permanently resell or depend on a third-party cloud control plane.

IZAKHONO CLOUD is intended to grow into a provider of:
- virtual compute and dedicated compute;
- managed application hosting and container workloads;
- block, object and backup storage;
- private networks, firewalls and load balancing;
- DNS, edge routing and TLS;
- managed databases and developer services;
- business email and collaboration infrastructure;
- security, observability, recovery and infrastructure automation.

This is a staged strategy. It does not claim that IZAKHONO currently owns data centres, physical servers, a carrier network or a live cloud region.

## 2. What “our own Hetzner” means

The comparison to Hetzner is a strategic benchmark, not a plan to copy its brand, software, website or proprietary systems.

IZAKHONO must own and control:
1. the customer-facing brand, catalogue, contracts and support;
2. the cloud control plane, APIs, portal, identity and tenant records;
3. provisioning, orchestration, metering, billing and audit software;
4. security policy, access controls, monitoring and incident processes;
5. the service definitions, product experience and customer relationship;
6. the software supply chain, infrastructure-as-code and recovery procedures.

Compute, storage, power, data-centre space, transit and upstream connectivity are separate physical resources. During early phases these may be leased from infrastructure suppliers or hosted in approved colocation facilities. Supplier use must be disclosed accurately. A leased server is not IZAKHONO-owned hardware, and a supplier's data centre is not an IZAKHONO data centre.

The long-term option to own physical facilities can be evaluated only after demand, capital, operations, connectivity and regulatory requirements justify it.

## 3. Relationship to existing IZAKHONO software

IZAKHONO CLOUD and IZAKHONO HOST are complementary but distinct:

- **IZAKHONO CLOUD:** infrastructure services and cloud control plane — compute, network, storage, images, resource lifecycle, metering and tenant isolation.
- **IZAKHONO HOST:** managed web/application hosting and customer site provisioning, built on top of approved IZAKHONO CLOUD capacity or another explicitly approved execution substrate.
- **IZAKHONO BUILDER:** application creation, validation, packaging and release workflows.
- **NODE01:** stable logical software/runtime identity. NODE01 is never a physical server, VM, hostname or hardware resource.
- **FORTRESS:** security, identity, secrets, audit, risk and operational control layer across the platform.

The current IZAKHONO BUILDER repository remains the software source of truth. Existing owned-runtime components should be reused where appropriate, not duplicated blindly.

## 4. Architecture planes

### 4.1 Cloud control plane
- tenant and organisation management;
- user identity, MFA, RBAC and scoped API tokens;
- product catalogue, plans, quotas and resource policies;
- compute, network, storage and image APIs;
- asynchronous job orchestration and lifecycle state;
- immutable audit events and operator approvals;
- usage metering, invoice calculation and billing integration;
- customer portal, operator console and support workflows.

### 4.2 Compute plane
- hypervisor-backed virtual machines;
- dedicated/bare-metal capacity;
- approved OS images and versioned templates;
- instance lifecycle: create, start, stop, reboot, resize, snapshot, rebuild and destroy;
- placement, capacity reservations and failure-domain awareness;
- health checks, host maintenance and evacuation planning.

### 4.3 Network plane
- tenant-isolated private networks and subnets;
- virtual interfaces, routing and address allocation;
- security groups and default-deny ingress;
- public IP assignment and reverse DNS workflow;
- load balancing and edge ingress;
- IPv4/IPv6 strategy;
- DDoS mitigation and upstream-provider boundaries.

### 4.4 Storage plane
- persistent block volumes;
- object storage with tenant-scoped buckets and policies;
- snapshots and versioning;
- encrypted backups with independent retention;
- restore verification and cross-host recovery;
- storage quotas, performance classes and lifecycle policies.

### 4.5 Platform services plane
- managed PostgreSQL and cache services;
- container and application hosting;
- DNS and TLS automation;
- mail hosting with reputation and deliverability controls;
- observability, logs, metrics and alerting;
- secrets management and key rotation.

### 4.6 Security and governance plane
FORTRESS governs identity assurance, privileged access, secret handling, audit integrity, policy enforcement, security telemetry and incident evidence. Production controls must include MFA, least privilege, separation of duties, secure boot/image provenance where supported, patch management, vulnerability management, network segmentation, backup encryption and incident response.

## 5. Logical architecture

Customer Portal / API  
→ IZAKHONO CLOUD Control Plane  
→ Policy + Quota + Approval Engine  
→ Job Orchestrator  
→ Provider-neutral Infrastructure Adapters  
→ Approved Compute / Network / Storage execution resources

Cross-cutting services: FORTRESS, audit, metering, billing, observability, backup and recovery.

The control plane must not be coupled to one hardware supplier. An execution host or supplier must be replaceable without changing customer-facing resource contracts or NODE01 identity.

## 6. Supplier and hardware strategy

### Stage A — controlled capacity
Use a small number of approved leased dedicated servers or colocation resources as execution capacity, only after pricing, ownership, jurisdiction, SLA, support, bandwidth, IP allocation and cancellation terms are reviewed. Supplier adapters may be used for bootstrap and inventory but IZAKHONO owns its own control plane and customer abstraction.

### Stage B — multi-host platform
Introduce independent control, compute, data, edge, DNS and backup roles. Separate failure domains. Maintain independent backups and secondary DNS. Never expose databases or control-plane administration directly to the public Internet.

### Stage C — regional cloud
Add additional regions or availability zones only when there is sufficient demand and demonstrated operations capability. Publish region, data-residency, service-level and support details truthfully.

### Stage D — physical infrastructure ownership
Evaluate owned racks, network equipment, power and eventually facilities only after a board-approved business case. Data-centre ownership is a separate capital-intensive business, not a prerequisite for launching a credible cloud platform.

## 7. MVP service catalogue

The first release should not attempt to reproduce every service offered by a mature hyperscaler.

1. **IZAKHONO Compute** — a limited, well-supported VM offering.
2. **IZAKHONO Storage** — snapshots and backup first; object/block storage after security and recovery testing.
3. **IZAKHONO Network** — private network, firewall and public IP lifecycle.
4. **IZAKHONO Host** — managed websites and application workloads on the same governed substrate.
5. **IZAKHONO DNS & Edge** — authoritative DNS, reverse proxy and TLS with redundant service design.
6. **IZAKHONO Mail** — only after abuse prevention, deliverability, reputation, redundancy and operational support gates pass.

Every product must have a defined resource limit, price basis, support boundary, service status, data-retention policy and recovery objective.

## 8. Tenant and resource model

Core entities:
- Organisation / Tenant
- User / Role / API Credential
- Project
- Region / Availability Zone
- Execution Host / Host Pool
- Compute Instance / Image
- Network / Subnet / Port / Firewall Policy / IP Address
- Volume / Snapshot / Object Bucket
- Resource Job / Event / Audit Record
- Usage Meter / Rate / Invoice / Credit
- Backup Policy / Restore Point / Recovery Test

All tenant-owned resources require tenant scoping, authorization checks, quotas and audit trails. Provider identifiers are stored as external resource references, never used as IZAKHONO logical identities.

## 9. Reliability and security gates

No resource is customer-production-ready until the relevant gates pass:
- host inventory and ownership/supplier authority verified;
- hardware, network and capacity preflight completed;
- tenant isolation and authorization tests pass;
- secure image and patch process documented;
- firewall defaults deny unintended ingress;
- secrets are encrypted and never stored in source control;
- metering and billing calculations are reconciled;
- snapshots and backups are restored in a separate test;
- monitoring, alerting and incident response are exercised;
- capacity, failure and host replacement tests pass;
- privacy, consumer, tax, telecoms and other applicable legal reviews completed;
- customer-facing service status and limitations are accurate.

A CI pass or successful VM creation is not proof of production readiness.

## 10. Commercial model

Use transparent monthly and hourly resource pricing with explicit limits and overage rules. Avoid hidden charges. Show estimated price before provisioning, require customer confirmation for billable actions, and provide usage visibility and invoices. Separate infrastructure cost, support cost, tax and margin internally. Never provision paid resources without the required owner/customer authorization.

## 11. Delivery sequence

### Phase 0 — discovery and inventory
- audit existing IZAKHONO HOST, control-plane and runtime code;
- identify available physical/virtual resources and their legal owner;
- record suppliers, accounts, regions, IPs, hardware, bandwidth and recurring costs;
- map existing DNS, storage, databases, backup and monitoring;
- identify what is implemented, tested, deployed and accepted.

### Phase 1 — control-plane foundation
- define stable resource API and state machines;
- implement tenant, project, role and quota model;
- define provider adapter contracts;
- build asynchronous jobs, audit and approval gates;
- add inventory-only adapter before provisioning.

### Phase 2 — private infrastructure MVP
- provision only approved test resources;
- implement compute lifecycle and isolated private networking;
- add image validation, telemetry, snapshots and recovery;
- run security, failure and restore tests.

### Phase 3 — limited customer pilot
- onboard a small number of invited customers;
- publish only verified services and capacity;
- reconcile usage and invoices manually before automation;
- maintain a clear support and incident process.

### Phase 4 — regional expansion
- add redundant capacity, DNS, backup and edge;
- introduce managed data services;
- automate billing, support and service-level reporting;
- expand only when measured reliability and unit economics justify it.

## 12. Immediate engineering work

1. Perform a read-only audit of the current IZAKHONO HOST, runtime control plane, provider adapters, owned-runtime compose file, bootstrap scripts and CI tests.
2. Produce a capability matrix: implemented, tested, deployed, verified, missing.
3. Inventory actual execution resources and distinguish them from logical NODE roles.
4. Design the IZAKHONO CLOUD resource API and adapter interface around the existing codebase.
5. Implement an inventory-only provider adapter and dry-run plan output before any paid provisioning.
6. Add cost estimation and explicit approval gates before create, resize, snapshot or destroy operations.
7. Establish an isolated test environment and acceptance evidence.

## 13. Explicit non-goals and safety boundaries

- Do not build a physical data centre in the first phase.
- Do not assume Hetzner, DigitalOcean, Vercel or any other supplier is connected or approved.
- Do not create paid servers, volumes, IPs, snapshots or bandwidth commitments without explicit approval.
- Do not expose tenant data, secrets, databases or control-plane interfaces publicly.
- Do not call the platform live until external reachability, security, backup/restore and customer acceptance are evidenced.
- Do not claim that IZAKHONO owns physical infrastructure that is leased or supplied by another party.
- Do not rename physical resources NODE01.

## 14. Definition of success

IZAKHONO CLOUD succeeds when a customer can create and manage a supported resource through IZAKHONO's own portal and API; the control plane enforces identity, quotas, isolation, approvals and metering; the workload runs on an explicitly identified and replaceable execution substrate; the customer receives transparent pricing and support; and the platform can recover from an individual host failure using tested procedures.

**Strategic principle: IZAKHONO owns the platform. Execution capacity is replaceable. Customers are not locked into a single infrastructure supplier.**
