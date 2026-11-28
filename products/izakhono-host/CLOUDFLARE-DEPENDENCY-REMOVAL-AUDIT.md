# IZAKHONO HOST — Cloudflare Runtime Dependency Removal Audit

**Status:** Audit complete; migration not yet authorized or implemented.  
**Scope:** Repository configuration and source paths under `products/izakhono-host`.  
**Architecture decision:** IZAKHONO-owned runtime, data plane, DNS authority and operational control are authoritative. Third-party services must not be the HOST runtime or system of record.

## Executive finding

The repository currently contains two overlapping HOST execution paths:

1. **Owned native runtime:** `docker-compose.owned.yml` runs `runtime/control-plane/server.mjs`, Caddy, CoreDNS, PostgreSQL, MinIO and Valkey. The control plane persists site/deployment state on its mounted data volume and exposes a local health endpoint.
2. **Cloudflare Worker/D1 application path:** `wrangler.jsonc`, `src/index.ts`, `src/providers.ts`, the HOST package typecheck and `.github/workflows/izakhono-host.yml` still describe and validate a Worker deployment with D1.

The native runtime exists and is exercised by a separate owned-runtime CI workflow. However, the repository does **not yet prove that the Worker/D1 path is unused or that the native control plane is the sole application authority**. Do not delete or disable the Worker path until its consumers, UI/API routes, customer records and migration requirements are accounted for.

## Verified residual dependencies

| Location | Current behavior | Required disposition |
|---|---|---|
| `products/izakhono-host/wrangler.jsonc` | Declares Worker entry point, `workers_dev`, static assets and D1 binding with placeholder database ID | Retire after consumer/data migration and replacement API acceptance |
| `products/izakhono-host/src/index.ts` | Worker fetch handler, D1 data access, customer onboarding, jobs and dashboard APIs | Migrate required contracts to IZAKHONO-owned control plane/data authority, then retire |
| `products/izakhono-host/src/providers.ts` | Cloudflare DNS API adapter and Cloudflare environment variables; also calls the owned native runtime for site provisioning | Replace DNS adapter with the IZAKHONO-owned DNS authority interface; retain native-runtime adapter behavior only where needed |
| `products/izakhono-host/src/index.ts` onboarding defaults | Defaults registrar and DNS provider fields to Cloudflare and queues `cloudflare` DNS jobs | Replace with explicit owned-authority/provider-neutral states; never silently select a third party |
| `.github/workflows/izakhono-host.yml` | Runs HOST typecheck and `wrangler deploy --dry-run` | Replace Worker validation with native control-plane/API, schema, security and Compose tests once migration is complete |
| `products/izakhono-host/package.json` | Typechecks `src/index.ts` | Re-scope tests to the supported owned HOST application boundary after API migration |
| `products/izakhono-host/migrations/*.sql` | D1-style SQL schema and seed data | Reconcile with the authoritative owned PostgreSQL schema and migration process before retiring; preserve customer/audit records |

## Owned path already present

- `docker-compose.owned.yml` defines the native HOST runtime, Caddy edge, CoreDNS, PostgreSQL, MinIO and Valkey.
- `runtime/control-plane/server.mjs` provisions sites and stores state under `DATA_DIR` (default `/data`).
- `.github/workflows/izakhono-owned-runtime-ci.yml` builds and smoke-starts the native runtime.
- `README.md` describes logical node roles separately from physical/virtual execution hosts and requires owner approval before activation.

These are repository and CI facts only. They do not establish that a physical execution host is bound, that the services are active, or that public DNS/TLS/customer acceptance has passed.

## Required migration sequence

1. **Inventory consumers:** identify every frontend, API client, automation, workflow, and customer operation that calls the Worker routes (`/api/health`, `/api/dashboard`, `/api/customers`, `/api/onboard`, `/api/jobs`, `/api/provisioning-plan` and job mutation routes). Record callers and expected request/response contracts.
2. **Set the owned system of record:** define the authoritative PostgreSQL schema and migration path for customers, domains, sites, mailboxes, plans, subscriptions, invoices, jobs and audit events. Reconcile existing D1 schema/seed history without losing records.
3. **Implement owned API parity:** implement and test required API contracts in the native HOST control plane (or a separately owned service on the IZAKHONO cluster). Enforce FORTRESS authorization, audit, tenant isolation, idempotency and typed job execution. Do not expose management APIs publicly by default.
4. **Implement owned DNS integration:** expose a narrow authenticated interface to the IZAKHONO authoritative DNS control plane. Require zone ownership, record validation, audit events, idempotency and independent resolver verification. CoreDNS being present in Compose is not by itself proof of a production-ready authoritative DNS service.
5. **Migrate and verify data:** define backup/export, reconciliation, dry-run, import, record-count/hash verification and rollback evidence before changing any source of truth.
6. **Move callers:** update each consumer to the owned API; run authenticated end-to-end tests and verify no remaining production caller depends on Worker/D1 routes.
7. **Retire Worker path:** only after the previous gates pass, remove Worker source/configuration, D1 migrations and Wrangler CI validation in a dedicated reviewed change. Remove obsolete secrets and bindings through an explicitly approved change process.
8. **Prove owned operation:** run on an identified owner-authorized execution host, verify private service health, backups/restores, DNS authority, public HTTPS and customer acceptance. CI success alone is not production evidence.

## Safety boundaries

- This audit does not delete files, migrate data, alter secrets, change DNS, activate services, deploy, purchase capacity or modify production.
- Do not replace Cloudflare with another third-party hosting/runtime platform.
- Do not assume the Worker path is safe to remove merely because native-runtime CI passes.
- Do not mark HOST as exclusively IZAKHONO-owned in operational terms until the caller/data/API migration and machine-side acceptance evidence are complete.

## Acceptance criteria for closure

- No production HOST caller depends on Worker/D1 endpoints.
- The owned API passes contract, authorization, tenant-isolation, audit and failure/retry tests.
- Customer, domain, site, billing and audit data are reconciled and recoverable on the owned PostgreSQL authority.
- DNS mutations flow only through the authorized IZAKHONO DNS control plane with independent verification.
- HOST CI validates the owned application/runtime, not Wrangler deployment.
- Worker/D1 configuration and code are removed in a reviewed retirement PR.
- Execution-host binding and operational acceptance are evidenced separately from CI.
