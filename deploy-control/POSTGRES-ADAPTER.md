# DEPLOY PostgreSQL transaction adapter

## Implementation

`postgres-adapter.mjs` adapts a trusted node-postgres Pool to the existing
`transitionDeploymentAtomically()` contract. It checks out one client and
uses that same connection for BEGIN, tenant/application/environment-scoped
deployment row locking, idempotency lookup/update, deployment metadata update,
DEPLOY audit append, and COMMIT. Any failure rolls back the entire transaction.

The adapter uses the Runtime Fabric `izakhono_runtime_deployments` table and
the DEPLOY-owned `izakhono_deploy_audit_events` append-only ledger created by
`migrations/0001_runtime_fabric_deploy.sql`. It does not create tables at API
startup, read a DSN from an untrusted request, initialize a store, run
migrations, change grants/RLS, or select a production database. The Runtime
Fabric deployment row lock serializes operations for one deployment;
idempotency records are stored under a SHA-256 digest of the idempotency key
inside the deployment's `metadata.deploy_control` JSON object. Only the digest,
request hash and replayable response are persisted.

## Disposable PostgreSQL integration tests

`postgres.integration.test.mjs` creates the required table shapes in a
dedicated local disposable database named `deploy_control_test`. It tests:

- Deployment state, idempotency response and DEPLOY audit commit together.
- Exact replay returns the original result without a duplicate audit event.
- Reuse of a key with a different canonical request hash is rejected.
- An injected audit failure rolls back deployment and idempotency metadata.
- Concurrent identical requests serialize to one transition and one replay.
- Concurrent conflicting requests cannot both mutate the deployment.
- Tenant/application/environment scope is enforced by the row lookup.

Run against a disposable local PostgreSQL instance only:

```sh
npm install --no-save --ignore-scripts --no-audit --no-fund pg@8.16.3
DEPLOY_TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/deploy_control_test \\
  node --test deploy-control/postgres.integration.test.mjs
```

The test refuses non-local hosts and any database name other than
`deploy_control_test`. It truncates only the two test tables and never reads a
production environment variable. Without `DEPLOY_TEST_DATABASE_URL`, tests
are explicitly skipped.

## Release boundary

This adapter and migration are a candidate implementation, not approval to
wire production writes. The database identity and shared transaction boundary
are not yet verified. The adapter uses tenant/application/environment
identifiers stored in Runtime Fabric deployment metadata; database
constraints, RLS isolation and least-privilege grants still require owner
review and live-environment verification.

Before production wiring, the accountable database owner must approve the
authoritative database, environment binding, metadata/schema mapping,
migration runner, rollback, privilege/RLS model and whether this is the
authoritative DEPLOY transaction boundary. If WebStart and Runtime Fabric are
separate databases, choose one authoritative owner and use a transactional
outbox in that database; do not dual-write and claim atomicity.

## Startup contract

The API startup gate checks the exact DEPLOY audit relation and append-only
trigger created by the migration, verifies database fingerprint and migration
checksum, and independently checks that the runtime role is not the owner of
the runtime, audit or migration-ledger tables. Runtime role grants must allow
the required runtime and audit operations while denying audit UPDATE, DELETE
and TRUNCATE. This is a read-only check; the migration/owner approval process
must provision the required grants and owners before startup.

`infra/runtime-fabric/controller/database_preflight.py` is the read-only
operator-side companion. A technical pass does not prove database ownership,
migration authority, RLS/grants or production authorization.
