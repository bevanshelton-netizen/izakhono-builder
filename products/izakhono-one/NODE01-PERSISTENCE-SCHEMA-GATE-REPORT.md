# NODE01 Persistence Schema Verification — Live Inventory

Status: LIVE SCHEMA INVENTORY COMPLETE; ATOMIC RPC PROPOSED, NOT APPLIED
Reviewed branch: `feature/node01-control-api-integration-2026-12-05`
Reviewed application commit before this follow-up: `04a4f8cdbab688f810e0803f63707b816494ec0c`
Database project: `IZAKHONO WebStart` (`yfawrenhudjomhnglfhq`)
Evidence source: repository `supabase/config.toml` points to this project; connected Supabase project metadata reports `ACTIVE_HEALTHY`.
Inspection date: 2026-12-05

## 1. Scope and privacy

Performed metadata-only reads: project status, table definitions, columns, primary/foreign keys, indexes, constraints, RLS flags, policy catalog, role grants, schema privileges, function signatures/security settings, and migration history.

No application rows, credentials, tokens, student records, secrets, or customer content were queried or returned. No database writes, migrations, grants, policies, or function deployments were performed.

## 2. Confirmed live schema

The live `one` schema contains both the node-control tables used by the current adapter and the broader service-runtime tables referenced by the older contract.

| Table | RLS | Primary key | Relevant role access |
|---|---|---|---|
| `one.node_registry` | enabled | `node_id` | `service_role`: SELECT, INSERT, UPDATE |
| `one.node_events` | enabled | `id` | `service_role`: INSERT only |
| `one.node_agent_credentials` | enabled | `node_id` | `service_role`: SELECT, INSERT, UPDATE |
| `one.service_registry` | enabled | `slug` | `service_role`: SELECT, INSERT, UPDATE, DELETE |
| `one.service_runtime_state` | enabled | `service_slug` | `service_role`: SELECT, INSERT, UPDATE, DELETE |
| `one.service_events` | enabled | `id` | `service_role`: SELECT, INSERT, UPDATE, DELETE |
| `one.runtime_events` | enabled | `id` | `service_role`: INSERT only |
| `one.audit_events` | enabled | `id` | `service_role`: SELECT, INSERT, UPDATE, DELETE |

The node registry has the columns expected by the adapter: node ID, environment, capabilities, runtime version, state, health, last-seen timestamp, revision, security posture, registration timestamp, desired workload, metadata and updated timestamp.

The node event table has node ID, event type, correlation ID, JSON payload and creation timestamp. The node credentials table stores a token hash, active flag, revocation timestamp and creation timestamp; no credential values were read.

The `service_role` has USAGE on schema `one`; `anon` and `authenticated` do not. RLS is enabled on the inspected tables. The policy catalog returned no explicit policies for the inspected `one` tables. The observed service-role path therefore relies on the privileged backend role and its grants; no public client path is authorized by this report.

## 3. Corrected findings

### F-01 — Table-family mismatch is not a live-schema blocker

The adapter's `one.node_registry` and `one.node_events` tables both exist in the configured live project with compatible columns. The older `one.service_*` contract tables also exist, but they are not the persistence tables currently used by the node adapter. The earlier source-only report overstated this as an unresolved live table mismatch; the live inventory corrects that finding.

### F-02 — State and event writes were non-atomic

The prior adapter used separate PostgREST requests for node upsert and event append. That permits state to persist while its event write fails.

### F-03 — No atomic node-control RPC exists yet

The live function inventory found no `one.commit_node_control_state` function and no node-attestation/challenge function. Existing node-related functions in `public` belong to the separate hosting-node release flow and are not treated as the NODE01 attestation authority.

### F-04 — Node event append has a useful privilege boundary

The service role has INSERT but not SELECT/UPDATE/DELETE on `one.node_events`, while it has SELECT/INSERT/UPDATE on `one.node_registry`. This supports append-only application event writes, although database-owner privileges remain outside that application boundary.

### F-05 — Independent cryptographic attestation is still absent

The live schema contains hashed node-token credentials, but no registered Ed25519 public-key lifecycle, durable one-time challenge table, verified attestation evidence, or atomic readiness promotion mechanism was found. A bearer token/heartbeat remains identity evidence only.

## 4. Engineering changes prepared

The application adapter now has a `commitStateAndEvent` path targeting `POST /rest/v1/rpc/commit_node_control_state`. The persistent control service uses this atomic path when available and fails closed if it fails. The old two-write compatibility path remains only for test doubles/non-production stores.

A SQL proposal is stored at:

`products/izakhono-one/database-proposals/commit-node-control-state.sql`

It defines a SECURITY INVOKER function, validates that node and event identities match, upserts `one.node_registry`, appends `one.node_events`, and revokes function execution from PUBLIC/anon/authenticated while granting it only to service_role. A PostgreSQL function call runs in one transaction, so an event insertion failure rolls back the registry update.

The proposal is not a deployed migration. It must be reviewed, created through the normal Supabase migration workflow, applied in a controlled window, and verified before this adapter change can be promoted or used in production.

## 5. Remaining gates

1. Review the SQL proposal and its privilege model.
2. Convert it into a versioned Supabase migration using the project's normal CLI migration workflow.
3. Obtain explicit approval before applying any production database migration.
4. Verify RPC execution as service_role and rejection for anon/authenticated; verify rollback on an induced event failure.
5. Add owner-enrolled Ed25519 key records, one-time challenges, signature verification, replay protection and independently corroborated health/security evidence in a separately reviewed design and migration.
6. Keep workload authorization and deployment verification fail-closed until attestation is implemented and tested.
7. Keep PR #921 draft and unmerged; do not deploy from this work.

## 6. Current conclusion

The configured live project and current node tables are now identified and inspected. The immediate consistency gap is addressed in application code through an atomic RPC adapter plus a reviewable SQL proposal. Production database state remains unchanged. NODE01 workload readiness and deployment verification remain deliberately blocked until the RPC is reviewed/applied and independent attestation is implemented.


## 7. Follow-up attestation source and live metadata review — 2026-12-06

A fresh read-only `list_tables` inspection of the configured project `yfawrenhudjomhnglfhq`, schema `one`, reconfirmed:
- `one.node_registry` primary key is `node_id`; current columns include environment, capabilities, runtime_version, state, health, last_seen_at, revision, security_posture, registered_at, desired_workload, metadata and updated_at.
- `one.node_events` primary key is `id`; columns include node_id, event_type, correlation_id, payload and created_at.
- No existing attestation key/challenge/evidence tables are present in the live schema inventory.
- The source SQL proposal's target table names and referenced node-registry/event columns are consistent with this metadata snapshot. This does not validate every PL/pgSQL statement or role execution path.

Since the initial inventory, the feature branch now contains source-level:
- Ed25519 key enrollment, rotation and revocation API lifecycle;
- one-time, <=60-second challenge generation and signed statement verification;
- an HTTPS independent observer adapter with pinned Ed25519 provider key, provider identity, freshness/expiry and node/workload/environment/release/nonce binding;
- signed provider evidence digest/reference persisted in the proposed atomic evidence receipt;
- SQL event appends for key enrollment, key rotation, revocation, challenge issuance and successful attestation;
- SQL checks binding the persisted challenge to both the top-level commit record and the signed statement, including timestamp-equivalent expiry;
- unit, HTTP, provider and end-to-end signed-attestation tests.

The live database remains unchanged. The SQL remains a proposal. Static SQL structural tests are not a PostgreSQL parser, and no disposable database has applied this migration. The external observer and real health/security probe implementation are not provisioned. Therefore NODE01 is still not production-ready.
