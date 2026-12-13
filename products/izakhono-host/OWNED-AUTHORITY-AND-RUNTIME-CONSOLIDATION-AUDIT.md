# IZAKHONO HOST — Owned Authority and Runtime Consolidation Audit

**Status:** Repository audit; no runtime or data changes authorized or performed.  
**Decision:** IZAKHONO-owned infrastructure is the target. This document identifies gaps that must be closed before any Worker/D1 retirement or NODE01 activation.

## Executive finding

The repository has multiple overlapping hosting implementations, and the current native HOST Compose stack does not yet make PostgreSQL the application system of record.

Distinct paths:
1. `products/izakhono-host/docker-compose.owned.yml` — HOST product stack (native site control plane, edge, CoreDNS, PostgreSQL, MinIO, Valkey, mail/contact services).
2. `infra/sovereign-host/compose.yaml` — separate sovereign-host stack (Caddy, PostgreSQL, Valkey, MinIO, Prometheus, Grafana, node-exporter).
3. `products/izakhono-host/src/index.ts` — Worker/D1 application with customer, domain, billing and job APIs.
4. `products/izakhono-host/runtime/control-plane/server.mjs` — native site-serving/provisioning API, persisting site/deployment state in JSON files under `DATA_DIR`.

These are not yet proven to be one integrated, PostgreSQL-backed HOST control plane. Do not activate both Compose stacks or assume they share state without an approved topology and tested integration plan.

## Verified gaps

### 1. PostgreSQL is present but not the native site control plane's data store

- HOST Compose defines PostgreSQL and a durable volume.
- Native runtime `server.mjs` uses `sites.json` and per-site files under `DATA_DIR`; it does not connect to PostgreSQL.
- Worker application uses a D1 binding and SQL for customers, domains, sites, mailboxes, subscriptions, invoices, jobs and audit events.
- PostgreSQL's presence in Compose is not evidence that business records have migrated to it or that it is authoritative.

**Required:** define a versioned PostgreSQL schema and migration runner; implement a native owned API/data-access layer; add transactional onboarding and job state transitions; verify backup/restore and record reconciliation before changing any source of truth.

### 2. API parity is incomplete

Worker business operations:
- `GET /api/health`
- `GET /api/dashboard`
- `GET /api/customers`
- `POST /api/onboard`
- `GET /api/jobs`
- `POST /api/jobs/:id/run`
- `PATCH /api/jobs/:id/status`
- `GET /api/provisioning-plan`

Native runtime currently exposes a narrower site API:
- `GET /health`
- `GET /api/sites`
- `POST /api/sites/provision`
- `POST /api/sites/:id/content`
- `POST /api/sites/:id/accept`
- `GET /api/tls/ask`

The native API does not yet provide parity for customer onboarding, billing ledger, mailbox inventory, typed business jobs, dashboard metrics or FORTRESS-backed business authorization/audit. The APIs are not equivalent.

### 3. Provider defaults conflict with the owned-DNS decision

- Worker onboarding defaults registrar and DNS provider values to Cloudflare.
- DNS jobs may be assigned to a Cloudflare provider and invoke its API adapter.
- Provisioning-plan response still describes a Cloudflare DNS adapter.
- Separate HOST DNS documentation specifies IZAKHONO authoritative DNS, independent nodes, TCP/UDP 53, registrar delegation and external resolver verification.

**Required:** make owned DNS the explicit target; use a gated `pending-owned-dns` state until the IZAKHONO authority endpoint is implemented and verified. Do not silently route new customer DNS operations to an external provider.

### 4. Two owned Compose stacks need a declared relationship

The HOST product stack and sovereign-host stack overlap in edge proxy, PostgreSQL, object storage and cache services, but have different service sets and networks. No verified contract establishes whether they are alternative profiles, separate environments, or layers of one cluster.

**Required:** publish one topology decision identifying the canonical production Compose entry point, network boundaries, persistent volumes, service ownership, upgrade/backup lifecycle and which stack is development/test only. Avoid starting duplicate stateful services on one host.

### 5. DNS authority is not production-proven

DNS authority documentation requires two independent authoritative nodes and registrar delegation. Product Compose currently defines a single CoreDNS service and an example local zone. A local DNS container is not public authoritative DNS acceptance.

**Required:** implement primary/secondary zone transfer and serial management, secure zone update API, DNSSEC plan, independent-network secondary, direct UDP/TCP queries and independent public resolver checks. Registrar delegation remains separately gated.

### 6. NODE01 activation must use the approved runbook

Product README identifies `NODE01-ACTIVATE.sh` and requires an identified, owner-authorized execution host. NODE01 is a logical software role, not a physical machine.

**Required:** run read-only preflight on the actual approved Linux execution host first. Activation is a separate state-changing step requiring explicit approval of target, configuration, cost and change plan. Never run it on an unidentified workstation or CI runner.

## Ordered implementation gates

1. Choose canonical topology and reconcile `products/izakhono-host` with `infra/sovereign-host`.
2. Establish PostgreSQL authority: schema, migrations, indexes, tenant isolation, transactions, audit and backup/restore.
3. Build native business API parity: customer/domain/site/mailbox/billing/job/dashboard contracts, FORTRESS auth, idempotency and authorization tests.
4. Integrate native DNS: authenticated zone/record control plane, audit, idempotency, primary/secondary operation and resolver verification.
5. Reconcile data: export/preserve D1 records; dry-run import; compare counts and deterministic hashes; test rollback and restore. No source switch until approved.
6. Move frontends, automation and integrations to the owned API; prove authenticated end-to-end workflows.
7. Retire Worker/D1 only in a separate reviewed change after gates 1–6 pass.
8. Activate NODE01 only after execution host identification/authorization, preflight, separately approved activation, recovery tests and private/public acceptance.

## Acceptance evidence

- Exactly one declared canonical production topology.
- Native PostgreSQL demonstrably authoritative for customer, domain, site, mail, billing, job and audit records.
- Native API contract, auth, tenant-isolation, idempotency, concurrency and failure/retry tests pass.
- D1 export/import reconciliation and restore evidence precede retirement.
- DNS authority independently reachable on both authoritative nodes over UDP and TCP, with verified delegation and resolver evidence.
- All required callers use the owned API; no production caller depends on Worker/D1.
- NODE01 software-to-execution-host binding is explicit and owner-authorized.
- Backup restore, service restart, public HTTPS and customer acceptance are independently evidenced.

## Safety boundaries

Documentation only. No code, data, secrets, DNS, registrar delegation, services, runtime state, infrastructure, CI integrations or production changes. This does not authorize deployment, purchases, Worker retirement, merging or NODE01 activation.
