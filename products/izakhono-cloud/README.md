# IZAKHONO CLOUD — Provider Platform v1

**IZAKHONO-owned cloud platform. African-owned infrastructure, built for Africa and the world.**

IZAKHONO CLOUD is the cloud-provider product layer: a customer-facing control plane and a provider-neutral orchestration system that can ultimately operate IZAKHONO-owned compute, network and storage infrastructure.

It is not a Hetzner reseller or a wrapper around one cloud vendor. The control plane, customer/resource model, APIs, policy, metering and orchestration contracts are IZAKHONO intellectual property. A substrate adapter is replaceable and does not own the customer relationship or platform state.

## Existing foundations reused

- IZAKHONO HOST remains the native website/tenant hosting runtime and edge baseline.
- NODE01 remains a logical software identity, never a machine, server, VM or hostname.
- FORTRESS remains the security and authorization boundary.
- PostgreSQL, MinIO and Valkey are existing owned-runtime service choices, not proof that a production cluster is running.
- The existing software-node runtime adapter is a separate concern from cloud-provider resource adapters.

## Product planes

1. **Cloud control plane** — organizations, projects, regions, zones, catalog, resource intent, jobs, events, audit and policy.
2. **Compute plane** — instance specifications and lifecycle contracts; initial hypervisor adapter target is Proxmox VE.
3. **Network plane** — private networks, address pools, security groups, firewall rules, public IP and DNS bindings.
4. **Storage plane** — block volumes, snapshots, object storage, backup and restore.
5. **Identity/security plane** — tenant isolation, RBAC, service identities, secrets, approvals and FORTRESS policy.
6. **Commercial plane** — usage events, metering, price books, invoices and payment reconciliation. No live charging is enabled by this foundation.
7. **Customer plane** — console, public API, resource catalog, support and service status.

## Current implementation scope

This foundation implements deterministic resource intents, a Proxmox VE adapter contract, asynchronous job orchestration, a PostgreSQL-backed transactional job store, tenant-scoped schema, OpenAPI and metering primitives. It deliberately separates:

- resource planning from provider execution;
- logical NODE identities from execution environments;
- provider resource IDs from IZAKHONO resource IDs;
- test/simulation from real provider mutation;
- usage metering from payment collection.

The adapter is read-only by default. Mutations require an explicit runtime enable flag, an owner approval token, an idempotency key and an allowed target node. Instance creation clones a catalog-approved Proxmox template and returns an asynchronous task; the orchestration worker verifies task completion before separately configuring the instance. Disk sizing is a template/catalog policy and must be validated before provisioning. The worker does not start instances. Ambiguous provider failures retain the capacity lease for reconciliation. Credentials are supplied only through the execution environment and must never be committed.

## Proxmox adapter

The initial substrate adapter targets the Proxmox VE REST API. It is a first execution adapter, not the product identity and not the final infrastructure ownership model. Proxmox can operate on approved IZAKHONO-owned compute capacity. No Proxmox endpoint, host, credentials, cluster or capacity is assumed to exist.

The adapter refuses mutation unless all gates are satisfied:
- `IZCLOUD_MUTATIONS_ENABLED=true`
- `IZCLOUD_OWNER_APPROVAL_TOKEN` is configured and matches the request approval token
- a non-empty idempotency key is supplied
- the target node is in `IZCLOUD_ALLOWED_NODES`
- TLS verification remains enabled
- required provider credentials are present

## Control-plane and commercial foundations

- `migrations/001_cloud_control_plane.sql` defines organizations, projects, regions, zones, capacity inventory, resources, jobs, job events, usage, price books, invoices and tenant isolation policies.
- `runtime/job-engine.mjs` queues against verified capacity, enforces idempotency and tenant scope, and coordinates asynchronous clone/configure tasks. It does not start instances.
- `runtime/postgres-job-store.mjs` provides transactional job persistence, tenant context, version-checked state transitions and job event history. The memory store is test/development-only.
- `runtime/postgres-capacity-reservations.mjs` locks verified owned capacity, atomically reserves CPU/RAM/disk, and provides commit/release operations for tenant-scoped leases. Provider failures with ambiguous outcomes retain capacity until reconciliation rather than risking overbooking.
- `api/openapi.yaml` defines the initial customer API surface for catalog, regions, instance/network/volume planning, resource submission and job inspection.
- `api/handler.mjs` implements an injected-authenticator HTTP handler with organization/project scope, body-size limits, sanitized job responses and non-mutating planning/submission routes. It returns an explicit non-production health response and does not execute provider mutations.
- `runtime/metering.mjs` creates content-hashed usage events and prices them only against an approved versioned price book. It does not issue invoices or request payment.
- Tenant/project composite foreign keys prevent cross-organization resource and invoice relationships at the database layer.

## Local checks

Run the dependency-free test suite from the repository root:

```bash
node --test products/izakhono-cloud/test/*.test.mjs
```

No external network, provider credentials, physical infrastructure, cloud spend or production activation is required to run these tests.

## Explicitly not activated

- no servers, VMs, containers, volumes, IP addresses or networks provisioned;
- no DNS, routing, firewall or public edge changes;
- no customer onboarding or public sign-up;
- no live billing, iKhokha charges or payouts;
- no external provider account connected;
- no NODE01 identity bound to hardware;
- no public production launch.

## Roadmap

- **Foundation:** resource model, policy gates, provider contract, Proxmox adapter and tests.
- **Control plane:** authenticated API integration, production PostgreSQL/RLS role verification, durable queue worker, reservation reconciliation and audit.
- **Network/storage:** SDN, IPAM, security groups, volumes, snapshots, object storage and recovery.
- **Console/commerce:** customer portal, catalog, usage ledger, invoices and approved payment integration.
- **Owned infrastructure:** capacity inventory, procurement/colocation decision, private staging, acceptance, then production regions and failure-domain resilience.

Production readiness requires independently verified compute capacity, network reachability, security review, backup/restore evidence, monitoring, incident procedures and customer acceptance. A successful software test is not proof of live cloud infrastructure.
