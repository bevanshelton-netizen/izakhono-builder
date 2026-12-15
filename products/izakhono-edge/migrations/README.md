# IZAKHONO EDGE Control-Plane Migration 001

File: `001_edge_control_plane.sql`

## Scope

Creates tenant-scoped PostgreSQL state for:
- tenants and zones;
- WAF/security policy versions;
- hostname-to-origin routes;
- certificate inventory;
- append-only signed configuration revisions;
- append-only operational audit events.

All tenant-owned tables enable and force row-level security. Policies read the transaction-local PostgreSQL setting `izakhono.tenant_id`. The authenticated API must derive this UUID from verified server-side identity and set it inside a transaction:

```sql
BEGIN;
SELECT set_config('izakhono.tenant_id', $1, true);
-- tenant-scoped statements only
COMMIT;
```

Never accept a tenant UUID or PostgreSQL session setting as proof of tenant identity from an untrusted browser request. The API authenticates the caller, resolves their authorized tenant membership, and only then sets the transaction-local context.

## Write and immutability boundaries

- `config_revisions` permits tenant-scoped SELECT and INSERT only through RLS policies; no UPDATE or DELETE policy is defined.
- `audit_events` permits tenant-scoped SELECT and INSERT only; no UPDATE or DELETE policy is defined.
- Signed config verification and monotonic revision enforcement happen in the trusted API before insert. The unique (tenant, zone, revision) constraint is a second line of defence.
- The migration does not create database roles, grant application privileges, store private signing keys or configure a production connection.

## Apply gate

This migration is committed as source only. Do not apply it to a live database until:
1. a dedicated staging PostgreSQL instance is identified and authorized;
2. migration execution role and API role are separated and reviewed;
3. grants are least-privilege and RLS is tested using the actual non-owner application role;
4. negative cross-tenant SELECT/INSERT/UPDATE/DELETE tests pass;
5. append-only tests prove audit and signed revision rows cannot be modified/deleted by the application role;
6. backup and restore of the schema and data are tested.

The migration has not been executed against a database. CI success does not imply schema application or production readiness.
