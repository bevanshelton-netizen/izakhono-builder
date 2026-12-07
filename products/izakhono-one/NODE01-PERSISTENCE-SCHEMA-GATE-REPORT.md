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


## 8. Follow-up live compatibility and Data API exposure gate — 2026-12-07

A further metadata-only read confirmed the exact current columns and types used by the proposed attestation migration:
- `one.node_registry.node_id` is non-null text; `state`, `health`, and `security_posture` are non-null text; `revision` is nullable text; `last_seen_at` and `updated_at` are timestamptz.
- `one.node_events.id` is non-null UUID with `gen_random_uuid()`; `node_id` and `event_type` are non-null text; `payload` is non-null JSONB; `created_at` is timestamptz.
- The migration's referenced node/event columns are type-compatible with this metadata snapshot. No application rows were read.

### F-06 — PostgREST custom-schema exposure is not verified

The adapter calls `/rest/v1/rpc/<function>` with `Content-Profile: one` and `Accept-Profile: one`. Supabase's current custom-schema guidance requires the schema to be explicitly listed under Dashboard → API Settings → Exposed schemas before Data API requests can target it. The database metadata tool cannot inspect that Dashboard setting. A read-only `current_setting('pgrst.db_schemas', true)` query returned NULL; that is not sufficient evidence that schema `one` is exposed or unexposed.

The live database confirms `service_role` has USAGE on schema `one`; `anon` and `authenticated` do not. This report does not recommend granting table access or function EXECUTE to either public role. Before staging adapter calls, an authorized operator must verify that `one` is in the Data API Exposed schemas setting and that the service-role-only RPC grants remain intact. If exposure is required, use the narrowest configuration that preserves the current role boundary; do not apply Supabase's broad example grants indiscriminately.

Reference: https://supabase.com/docs/guides/api/using-custom-schemas

### F-07 — Runtime owner authentication is not configured

Source now contains a Supabase Auth `/auth/v1/user` bearer-verification adapter and explicit `IZAKHONO_OWNER_USER_IDS` allowlist support. The runtime has not been independently verified to contain these settings or the correct owner UUID. Until configured and tested, owner administration must remain disabled. Supabase Auth user lookup is not claimed to provide immediate session-revocation semantics; a separately reviewed session freshness/revocation mechanism remains required.

### F-08 — Feature branch is materially behind main

A repository comparison reported the NODE01 feature branch 122 commits ahead and 54 commits behind `main` at the time of inspection. This is a significant integration/review risk. No rebase, merge, branch reset or force-push was attempted. Review the intervening mainline changes and resolve conflicts on an isolated integration branch before any promotion.

### Current gate conclusion

The SQL proposal is metadata-compatible at the inspected column/type level, but full live compatibility is not established. PostgREST schema exposure, exact runtime owner configuration, session freshness/revocation, full SQL behavior on the live schema, real observer provisioning, and owned staging validation remain open. No live writes, migrations, grants, Dashboard settings, deployments or billing changes were made.


## 9. CI regression and correction — 2026-12-07

GitHub Actions run set for source commit `38ede5d253bc052abec31d48f35d6f3dea95ebea` identified a fixture regression introduced when the observer protocol-version requirement was hardened:
- Owner authentication tests: PASS.
- Provider signature and freshness tests: PASS.
- Node Ed25519 attestation tests: PASS.
- End-to-end signed node + independent provider test: FAILED because its signed observer envelope omitted required `protocol_version: 1`.
- The same end-to-end test failure caused the IZAKHONO ONE Checks and Validation workflows to fail.
- Architecture invariant and Continuous Execution passed.
- Control Plane workflow was still running when first inspected; its final result must be read separately.

Correction committed as `8bf9e0c4ec43e12f06a15ab10fc848b93d45da1e`: the end-to-end observer fixture now includes `protocol_version: 1`, matching the production verifier contract. A new CI result for this corrected commit has not yet been returned at the time of this report update. Do not treat the correction as verified until the workflows complete successfully.
