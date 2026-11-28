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
- import compatibility for legacy DNS TTL value `1`;
- safe repeat execution (no reapplication);
- rejection of modified migration history;
- rejection of files without transaction boundaries.

CI uses a disposable database only. A passing CI run is not approval to run against an owner database.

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

## Rollback and data handling

The initial schema migration is additive; it does not copy or delete customer records and it does not switch application reads or writes. Do not attempt an improvised reverse-DDL rollback. If a migration must be backed out, stop dependent changes and restore the verified pre-change backup into an isolated recovery target, then follow the approved recovery plan.

Legacy SQLite/D1 data import is a separate future change. It must include explicit field mapping, boolean and timestamp conversion, JSON validation, foreign-key/orphan checks, row counts, deterministic content hashes, reconciliation evidence and a tested rollback. Existing provider labels in historical customer records are preserved as historical data; their presence does not authorize using those providers for new IZAKHONO infrastructure.

## Current boundary

This runbook and runner do not:
- connect the HOST API to PostgreSQL;
- migrate customer or site data;
- activate DNS, edge, mail or public routing;
- start or activate NODE01;
- authorize a production database change.
