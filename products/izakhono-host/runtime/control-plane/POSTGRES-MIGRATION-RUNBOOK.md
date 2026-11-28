# IZAKHONO HOST PostgreSQL migration runbook

## Scope

The native PostgreSQL authority schema is an additive foundation. The migration runner is deliberately separate from the HOST service startup path: starting the site runtime does not apply database migrations.

The runner:
- accepts only ordered files named `NNNN_description.sql`;
- requires each migration to contain explicit `BEGIN;` and `COMMIT;` boundaries;
- serializes concurrent runs with a PostgreSQL advisory lock;
- records a SHA-256 checksum for every applied migration;
- skips an already-applied migration only when its checksum still matches;
- fails closed if an applied migration file has been edited;
- records the migration ledger row in the same transaction as the schema change.

## CI verification

The owned-runtime workflow starts an ephemeral PostgreSQL 17 service and tests:
- first application of the native authority schema;
- presence of the HOST and owned DNS authority tables;
- the starter plan seed;
- import compatibility for legacy DNS TTL values `1` and values above one day;
- required legacy business-table columns and PostgreSQL boolean/JSONB types;
- transactional site/deployment writes, idempotent deployment insertion and rollback on a failed foreign-key write;
- safe repeat execution (no reapplication);
- rejection of modified migration history;
- rejection of files without transaction boundaries.

CI uses a disposable database only. A passing CI run is not approval to run against an owner database.

## Legacy schema compatibility review

The current PostgreSQL draft has been compared with the repository's existing HOST migrations:

- `products/izakhono-host/migrations/0001_host.sql`
- `products/izakhono-host/migrations/0002_customer_001.sql`
- `products/izakhono-host/migrations/0003_dns_authority.sql`

The PostgreSQL schema retains the existing customer, domain, site, DNS, mailbox, plan, subscription, invoice, job, audit and owned-DNS concepts. It also adds native site/deployment fields and idempotency storage needed by the runtime.

Reconciliation must explicitly handle these differences before any import:

| Legacy representation | PostgreSQL target / required treatment |
|---|---|
| SQLite `INTEGER` booleans | Convert only validated 0/1 values to PostgreSQL `BOOLEAN` |
| ISO/text timestamps | Parse and validate to `TIMESTAMPTZ`; preserve original values in migration evidence |
| JSON stored as text | Validate every value before casting to `JSONB`; reject malformed rows |
| Site `domain_id` relation | Resolve the canonical domain through `host_domains`; reject missing or ambiguous joins |
| Site deployment provider/project/url | Preserve as historical metadata; do not activate provider integrations |
| DNS TTL | Preserve legacy sentinel `1` and larger valid values; do not silently normalize |
| DNS zone customer references | Check every customer reference for orphans before applying the new foreign key |
| Customer/domain/site IDs | Preserve source IDs; detect duplicate IDs and domain collisions before import |

The existing customer bootstrap migration is evidence of legacy records, not a command to recreate them blindly in a new database. Customer #001, mailbox, invoice, subscription, DNS and job records must be reconciled against the actual source database before import. Historical provider labels are data only and do not authorize external infrastructure adapters.

The migration tests exercise the TTL compatibility boundary, including the legacy value `1` and a value above one day. They do not constitute a complete D1 data reconciliation test. That requires a separately authorized source export, deterministic field mapping, row counts, content hashes, orphan reports and a tested rollback.

## Owner-authorized execution procedure

Do not run this procedure until the database owner has approved the exact target, change window, backup, restore test and operator.

1. Confirm the target is the intended IZAKHONO-owned PostgreSQL instance and verify its identity out-of-band.
2. Take a consistent database backup and verify that it can be restored to an isolated database.
3. Review the migration files and the expected schema objects for the exact commit being released.
4. Supply `DATABASE_URL` through the approved secret manager or protected execution environment. Do not paste credentials into chat, commit them, or place them in shell history.
5. From the control-plane directory, explicitly authorize the command:

   ```sh
   HOST_MIGRATIONS_CONFIRM=APPLY_TO_CONFIGURED_DATABASE npm run migrate
   ```

6. Capture the migration output and database migration-ledger rows as evidence.
7. Verify the expected tables, constraints, indexes and starter plan before any application is pointed at PostgreSQL.

The command fails closed without the exact confirmation variable and a configured `DATABASE_URL`. It is not called by `npm start`, Docker startup or Compose.

## Runtime storage mode

The native control plane now includes an opt-in PostgreSQL persistence adapter for site metadata and deployment records. The current API-backed PostgreSQL scope is limited to site lifecycle state; customer, domain, mailbox, subscription, invoice, job, audit and owned-DNS tables are schema foundations, not yet fully wired business APIs.

- `HOST_STORAGE_DRIVER` defaults to `filesystem` in the container and Compose configuration.
- Set `HOST_STORAGE_DRIVER=postgres` only in an approved test or owner-authorized environment after the schema is migrated and existing site state has been reconciled.
- PostgreSQL mode requires `PGHOST`, `PGDATABASE`, `PGUSER` and `PGPASSWORD`. It fails at startup if any are missing and reports an unhealthy `/health` response if the database becomes unavailable. Configure a dedicated least-privilege application role; do not use the PostgreSQL superuser for the runtime.
- Site metadata and deployment changes are written transactionally. Static site files remain on the persistent `DATA_DIR`; this change does not move site content into PostgreSQL or object storage.
- The filesystem store remains the default. No existing deployment is switched by this change.

The CI workflow tests migration execution and a disposable PostgreSQL-backed HTTP provisioning, read and site-serving path. This validates the adapter in CI only; it does not prove production readiness or authorize switching a live installation.

## Current native API parity

The native control plane now exposes PostgreSQL-backed read paths for:

- `GET /api/dashboard`
- `GET /api/customers`
- `GET /api/domains` (read-only native domain inventory; no registrar or DNS side effects)
- `GET /api/jobs`
- `PATCH /api/jobs/:id/status` (transactional update with audit event)
- `POST /api/onboard` (atomic customer/domain/site/subscription/invoice/job/mailbox/audit creation with optional idempotency key)
- `GET /api/provisioning-plan`
- `GET /api/health` (public health probe)
- the existing site list, provisioning, content and evidence-backed acceptance paths

The owner API accepts the native bearer token and the existing `x-host-admin-secret` header for compatibility. Both are checked against the configured runtime secret using constant-time comparison.

This is a partial parity milestone, not a D1 retirement gate. Job execution, full DNS lifecycle, mailbox operations, invoice/subscription management and FORTRESS-backed audit workflows still require additional PostgreSQL repository methods, transactional API handlers and end-to-end tests. The onboarding endpoint creates the initial subscription and invoice ledger rows, but payment collection and reconciliation are not implemented. Do not redirect production callers or retire Worker/D1 until those paths have equivalent authorization, idempotency, tenant isolation and recovery evidence.

## Rollback and data handling

The initial schema migration is additive; it does not copy or delete customer records and it does not switch application reads or writes. Do not attempt an improvised reverse-DDL rollback. If a migration must be backed out, stop dependent changes and restore the verified pre-change backup into an isolated recovery target, then follow the approved recovery plan.

Legacy SQLite/D1 data import is a separate future change. It must include explicit field mapping, boolean and timestamp conversion, JSON validation, foreign-key/orphan checks, row counts, deterministic content hashes, reconciliation evidence and a tested rollback. Existing provider labels in historical customer records are preserved as historical data; their presence does not authorize using those providers for new IZAKHONO infrastructure.

## Current boundary

This runbook and runner do not:
- enable PostgreSQL storage by default (the runtime remains on filesystem storage unless explicitly configured);
- migrate existing customer or site data from legacy stores;
- provide complete PostgreSQL API parity for customers, domains, mailboxes, billing, jobs, audit or DNS;
- activate DNS, edge, mail or public routing;
- start or activate NODE01;
- authorize a production database change.
