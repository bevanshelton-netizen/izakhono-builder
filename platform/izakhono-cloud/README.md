# IZAKHONO CLOUD
## Owned cloud control plane — architecture and delivery baseline

**Owner:** IZAKHONO Africa (Pty) Ltd
**Status:** Engineering foundation with mock control plane and private deployment template. Not deployed; not a production cloud provider.

IZAKHONO CLOUD is the IZAKHONO-owned alternative to a conventional cloud-provider control panel. It is designed to orchestrate compute, networks, storage, DNS, deployment, identity, security and usage through IZAKHONO-owned APIs and interfaces.

## Delivered foundations
- Provider-neutral TypeScript control-plane core with tenant/project isolation, permissions, idempotency, quotas, audit and lifecycle operations.
- Verified-host eligibility and deterministic placement policy, plus PostgreSQL host inventory and transactional capacity reservation/release with host row locks.
- PostgreSQL-backed universal resource ledger with organization-scoped row locking, held/committed/released lifecycle, active workload idempotency and durable reservation accounting.
- Local-only mock compute adapter and deterministic test suite.
- Persistent D1 schema and Worker API implementation with hashed bearer tokens and one-time owner bootstrap.
- Responsive owner console for connection, projects, mock instances and usage.
- Private Cloudflare Worker/D1 compatibility template with public Workers.dev routes disabled; it is not the canonical IZAKHONO-owned production runtime.
- Integration map to existing IZAKHONO HOST, DNS, MAIL, runtime fabric and FORTRESS.

## Software-defined infrastructure mission
IZAKHONO's north star is to replace dedicated infrastructure appliances and per-customer servers with pooled, policy-controlled software services wherever technically sound. The underlying processors, memory, storage, power and network remain physical; the software virtualises, shares and orchestrates them. See [`SOFTWARE-DEFINED-INFRASTRUCTURE.md`](./SOFTWARE-DEFINED-INFRASTRUCTURE.md) for the programme architecture and phased engineering plan.

## Ownership boundary
IZAKHONO owns the product source, API contracts, identity policy, tenant model, audit, workload definitions, provider adapters and customer experience. External compute providers are replaceable execution backends, not the owner of the platform.

IZAKHONO can own the software/control plane while physical execution capacity is separately operated by IZAKHONO or supplied by a replaceable approved runtime partner. This repository does not claim that data-centre facilities, public IP allocations, carrier links, redundant storage or 24/7 operations are already owned.

See [`CAPACITY-AND-OWNERSHIP.md`](./CAPACITY-AND-OWNERSHIP.md) for the owned host-pool architecture, customer service scope, N+3 design target and hardware activation gates.

## Modules
1. Identity and tenancy — organisations, projects, members, service identities, RBAC and scoped API credentials.
2. Compute — instances, lifecycle, images, CPU/RAM/disk profiles, placement and provider adapters.
3. Network — private networks, subnets, firewall policy, IP allocation and attachment.
4. Storage — volumes, snapshots, object storage, backup and restore.
5. DNS — zone and record orchestration against IZAKHONO authoritative DNS.
6. Images and registry — immutable artifacts, provenance and scanning.
7. Deployments — declarative releases, health checks and rollback.
8. Observability — metrics, logs, events and usage.
9. Billing and quotas — internal ledger, metering, plans and invoices; payment collection remains a separate regulated/payment integration.
10. Security — least privilege, secrets isolation, audit, encryption, backups and recovery.
11. IZAKHONO FABRIC — common workload abstraction for VM, container and WASM execution, host attestation and verified receipts.

## Local validation
Run `npm run cloud:control-plane:test`, `npm run cloud:operations:test`, `npm run cloud:host-api:test`, `npm run cloud:provider:test`, `npm run cloud:control-plane:typecheck` and `npm run cloud:host-api:typecheck` from the repository root. Validate the isolated native runtime with `npm install --prefix platform/izakhono-cloud/host-runtime` and `npm run typecheck --prefix platform/izakhono-cloud/host-runtime`. Apply PostgreSQL migrations in order: `migrations/postgres/0001_control_plane.sql`, then `migrations/postgres/0002_operation_leases.sql`, then `migrations/postgres/0003_host_registry.sql`, and finally `migrations/postgres/0004_resource_reservations.sql`. The mock adapter makes no network calls and creates no billable resources.

## Activation gates
Follow `DEPLOYMENT-GATES.md`. The intended owned deployment is the native IZAKHONO HOST runtime with PostgreSQL using `migrations/postgres/0001_control_plane.sql`. The current Worker/D1 implementation is a compatibility prototype, not a requirement and not the production source of truth. Do not deploy either path until the runtime/account is explicitly approved, database identity is configured, secrets are stored securely and a private test plan is approved.

## No-cost safety boundary
No provider purchase, paid resource creation, DNS/MX/nameserver change, firewall exposure or production route change is performed by this branch. Real compute provisioning remains disabled until a reviewed adapter, verified execution host and explicit cost approval exist. The durable queue, worker runner, native HOST API, server entrypoint, verified-host placement contract and host inventory schema are implemented as code, but are not deployed or connected to a live executor or database. Host placement and transactional reservation/release are implemented as software foundations. The universal resource ledger now has a PostgreSQL adapter and migration, validated with a deterministic fake-database contract test; disposable real-PostgreSQL concurrency and migration integration tests remain required. Host attestation/enrolment, a real host agent, capacity heartbeat ingestion and production placement integration remain gated engineering work.
