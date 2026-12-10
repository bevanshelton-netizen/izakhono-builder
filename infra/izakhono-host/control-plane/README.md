# IZAKHONO HOST — Control-plane foundation

**Status:** Engineering foundation only; not production hosting.

This dependency-free Node.js service is the first locally runnable component of IZAKHONO HOST. It is deliberately read-only and fail-closed.

## Current functions

- Serves a simple control-plane dashboard.
- Exposes `GET /health` and `GET /healthz` for control-plane process health.
- Exposes `GET /api/v1/overview` with explicit runtime adapter, runtime and launch status.
- Exposes `GET /api/v1/operator/diagnostics` behind signed operator JWT validation and role allowlisting.
- Emits structured audit events for operator diagnostic access and authentication failures.
- Includes a reusable, fail-closed tenant/project authorization policy.
- Includes a provider-neutral identity resolver that accepts only a verified UUID-backed principal and fails closed when no authentication adapter is configured.
- Includes a read-only PostgreSQL tenant/project repository using verified server-side identity and transaction-local scope.
- Includes an append-only PostgreSQL audit writer that derives the actor from a verified principal, validates event metadata, parameterizes inserts, and rolls back on failure.
- Includes an additive PostgreSQL tenant, membership, project and audit-event schema with row-level security.
- Rejects non-GET requests and unknown routes.

A healthy control-plane process does not mean a production runtime is connected. The launch gate remains blocked until actual runtime evidence and security controls exist.

## Node classification — non-negotiable

`NODE01` through `NODE04` are software components in the IZAKHONO platform architecture. They are not physical servers, virtual machines, Incus hosts, or execution hosts, and they must never be counted as runtime capacity or treated as machines that need to be powered on.

The `softwareNodes` field in the overview reports these software components with `executionHost: false`. Physical compute capacity is reported separately under `runtime.executionHosts` and the approved execution-host count. An empty execution-host inventory means no certified physical compute host is connected; it says nothing about the software-node inventory.

## Runtime adapter boundary

`runtime-adapter.mjs` defines the provider-neutral runtime contract and currently supplies a disabled adapter only. The provider selector recognizes `none` and `incus`, but selecting Incus does **not** connect to it or enable operations. Every inspect/list/create/delete operation fails closed with `runtime-adapter-disabled`.

There is intentionally no network client, credential loader, host discovery, or infrastructure side effect in this increment. An Incus implementation must be added only after a separately approved host exists and the adapter, authentication, audit, isolation, and recovery controls pass review. Environment variables cannot enable runtime operations.

## Run locally

Requires Node.js 22 or compatible:

```sh
npm test
npm start
```

Open `http://127.0.0.1:8080`.

## Run as a container

```sh
docker build -t izakhono-host-control-plane:0.1.0 .
docker run --rm -p 127.0.0.1:8080:8080 izakhono-host-control-plane:0.1.0
```

The sample binds to loopback on the host. Do not expose the dashboard publicly. Customer authentication and tenant isolation are not yet integrated into customer-facing routes.

## Operator diagnostics authentication

The operator diagnostics endpoint accepts externally issued HS256 JWTs only. The token must contain `iss=izakhono-host`, `aud=izakhono-host-control-plane`, a non-empty `sub`, an allowed `role` (`viewer`, `operator`, or `admin`), integer `iat` and future integer `exp` claims, with `exp` no more than one hour after `iat`. Optional `nbf` must be an integer and no more than 30 seconds in the future. Configure `HOST_OPERATOR_JWT_SECRET` with at least 32 bytes of secret material through a deployment secret manager. There is intentionally no token-issuing/login endpoint. Missing or weak configuration returns 503; invalid tokens return 401. Failed authentication is throttled in-process at 12 failures per source IP per 60-second window; this is a local abuse guard, not distributed rate limiting. Operator events are written as structured JSON to stderr. This endpoint is read-only.

## Authentication provider boundary

`identity-provider.mjs` defines a provider-neutral adapter contract. A separately reviewed authentication integration must verify the request and map its trusted subject to a stable HOST user UUID before this resolver returns a principal. Missing provider configuration returns 503; verification failures and malformed identities return generic denials. Tenant and project permissions are deliberately not accepted from identity-provider claims; they must be loaded from trusted HOST persistence for each request. No identity provider, credentials, login flow or customer route is configured by this module, and it is not yet wired into HTTP routes.

## PostgreSQL metadata foundation

The additive schema is in `migrations/001_host_tenant_project_foundation.sql`. It defines tenant membership, tenant-scoped projects, audit events, indexes and row-level security. It expects PostgreSQL 15+ and uses transaction-local `app.izakhono.user_id` set only by trusted server code after authentication. A missing identity denies access. Runtime database credentials must not own these tables or have `BYPASSRLS`; grant only minimum required privileges.

This migration is included for review and controlled test validation. The HOST CI workflow applies it only to an ephemeral PostgreSQL 16 service database created for that workflow run, then executes the RLS certification suite and discards the database with the job. CI does not apply it to any persistent environment. No existing Supabase or production database is modified. Before applying it to a separately provisioned HOST environment, review the policies, take an appropriate backup, and approve the target explicitly.

## Tenant/project persistence boundary

`tenant-repository.mjs` is an injected PostgreSQL-pool adapter for tenant and project reads. It requires a verified server-side principal, sets identity transaction-locally, scopes queries by active membership, and releases the connection after commit or rollback. It is not wired to HTTP routes and no database connection is configured. Its tests use a fake pool; they do not prove live PostgreSQL/RLS behavior.

## Tenant audit-write boundary

`audit-writer.mjs` is an injected append-only writer for a separately provisioned HOST database. It derives `actor_user_id` exclusively from the trusted `principal.userId`, validates tenant/project UUIDs, event type, outcome, request ID and bounded JSON details, then performs a parameterized INSERT in a transaction. It never accepts a caller-supplied actor as authority and exposes no update/delete operation. The database RLS INSERT policy independently requires the actor to match the transaction-local identity and have active tenant membership.

The writer is not wired to HTTP routes, no pool or database credentials are configured, and its tests use a fake pool. These tests do not establish live PostgreSQL grants, RLS, append-only permissions or authentication integration. Before activation, test against a separate isolated HOST database with a non-owner role lacking `BYPASSRLS`, INSERT/SELECT-only audit grants, negative cross-tenant cases and independently reviewed authentication middleware. PostgreSQL custom GUC identity is not unforgeable; database credentials must remain server-side and arbitrary SQL execution must be prevented.

## Incus security and certification

The detailed security boundary, host certification record, tenant isolation requirements, lifecycle approval model, audit/incident controls, automated acceptance tests and staged release gates are defined in [`INCUS-SECURITY-CERTIFICATION.md`](./INCUS-SECURITY-CERTIFICATION.md). This is a design and review artefact only; it does not enable a runtime connection.

## Remaining implementation gates

1. Integrate authenticated operator identity and role-based access with tenant/project boundaries.
2. Certify the audit writer against a separate isolated HOST PostgreSQL database and least-privilege role.
3. Add tenant/project persistence APIs with transaction-scoped identity and audited decisions.
4. Implement and independently test the Incus adapter behind explicit disabled-by-default activation.
5. Add approved-host onboarding, deployment planning, immutable release verification and rollback.
6. Add backup/restore and failure/recovery evidence.
7. Build the customer portal and billing only after isolation and audit controls pass.

No cloud host is provisioned by this package. No customer data, DNS, payment services or existing Supabase project is modified.

## Isolated PostgreSQL RLS certification

`HOST-POSTGRESQL-CERTIFICATION.md` documents the manual least-privilege database certification gate. `tests/rls-certification.sql` is a psql test script for a separately provisioned, isolated non-production HOST database. It is run by CI against a disposable PostgreSQL 16 service database using a non-login `NOSUPERUSER NOBYPASSRLS` application role with minimum grants; it must never be pointed at production or the existing Supabase project. The script transactionally seeds fixtures, checks tenant-scoped visibility and audit insert restrictions, and rolls back. Successful CI execution is integration evidence for that disposable database only, not proof of production security, identity middleware, backups, or recovery. Review role grants and test SQL before use.
