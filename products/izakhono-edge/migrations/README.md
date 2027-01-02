# IZAKHONO EDGE Control-Plane Migrations

## Migration 001 — Control plane

File: `001_edge_control_plane.sql`

Creates tenant-scoped PostgreSQL state for tenants, zones, WAF/security policies, routes, certificate inventory, signed configuration revisions and append-only audit events.

All tenant-owned tables enable and force row-level security. Policies read the transaction-local PostgreSQL setting `izakhono.tenant_id`. The authenticated API derives this UUID from verified server-side identity and sets it inside a transaction:

```sql
BEGIN;
SELECT set_config('izakhono.tenant_id', $1, true);
-- tenant-scoped statements only
COMMIT;
```

Never accept a tenant UUID or PostgreSQL session setting as proof of tenant identity from an untrusted browser request. The API authenticates the caller, resolves authorized tenant membership, and only then sets the transaction-local context.

## Migration 002 — DNS ownership challenges

File: `002_zone_ownership_challenges.sql`

Adds tenant-scoped, short-lived DNS TXT ownership challenges. Only SHA-256 token hashes are stored. A challenge is single-use and expires; issuing a replacement supersedes an earlier pending challenge.

The API returns the exact TXT record name/value for the domain owner to publish with their existing DNS provider. Verification uses a trusted DNS resolver adapter and changes only the EDGE control-plane zone status after a matching TXT proof is found. **No public DNS record is created, edited or deleted by challenge issuance or verification.**



## Migration 003 — Sovereign DNS records, signed revisions and activation evidence

File: `003_edge_dns_records_and_revisions.sql`

Adds tenant-isolated DNS record state, append-only signed zone bundles tied to a verified ownership challenge, and append-only activation evidence. HOST is an onboarding/client layer; EDGE PostgreSQL is the authoritative DNS customer/zone/record source of truth for sovereign infrastructure. Signed revisions require the verified challenge ID and timestamp. The signer is injected by FORTRESS; EDGE verifies the returned Ed25519 envelope before persistence.

The current authority agent reports local primary activation and optional authenticated secondary SOA evidence. Parent delegation, DNSSEC and public recursive-resolver evidence remain separate acceptance gates.

## Write and immutability boundaries

- `config_revisions` permits tenant-scoped SELECT and INSERT only through RLS policies; no UPDATE or DELETE policy is defined.
- `audit_events` permits tenant-scoped SELECT and INSERT only; no UPDATE or DELETE policy is defined.
- Ownership challenges permit tenant-scoped SELECT, INSERT and UPDATE for lifecycle transitions. Token values are never stored.
- Signed config verification and monotonic revision enforcement happen in the trusted API before insert.
- Migrations do not create database roles, grant application privileges, store private signing keys or configure a production connection.

## Apply gate

These migrations are committed as source only. Do not apply them to a live database until:
1. a dedicated staging PostgreSQL instance is identified and authorized;
2. migration execution role and API role are separated and reviewed;
3. grants are least-privilege and RLS is tested using the actual non-owner application role;
4. negative cross-tenant SELECT/INSERT/UPDATE/DELETE tests pass;
5. append-only tests prove audit and signed revision rows cannot be modified/deleted by the application role;
6. ownership-challenge lifecycle, expiry, replay and resolver-failure tests pass against staging;
7. backup and restore of the schema and data are tested.

The migrations have not been executed against a database. CI success does not imply schema application or production readiness.
