# FORTRESS persistent audit bridge — release gates

## Scope

This change routes NODE-control events into the existing private `one.audit_events` table through the existing service-role-only `public.iz_one_node_control` RPC. It also exposes a read-only audit capability/count/last-event snapshot to the authenticated owner Command Centre.

This is a source proposal only. It does not apply SQL, alter Supabase settings, deploy an Edge Function, or create audit records.

## Required release order

1. Generate a new migration with the installed Supabase CLI workflow; do not apply the proposal SQL file directly as a migration.
2. Review the generated migration and confirm the existing RPC remains `SECURITY INVOKER`, has an empty search path, checks `current_user = 'service_role'`, and grants EXECUTE only to `service_role`.
3. Apply the reviewed database migration first.
4. Verify the live function's grants and verify the private `one.audit_events` table remains RLS-enabled and unavailable through public Data API exposure.
5. Deploy the Edge Function source second.
6. From the authenticated owner workspace, verify audit capability is reported only when the RPC status action succeeds.
7. Register/heartbeat a test node only after owner approval. Confirm one matching row appears in both `one.node_events` and `one.audit_events`, and confirm a failed audit insert blocks the corresponding node state mutation.

## Safety invariants

- No direct PostgREST exposure of schema `one`.
- No public or authenticated execution grant for the backend RPC.
- NODE and FORTRESS audit rows are inserted by one RPC transaction; both commit or both roll back.
- Audit write failure is fail-closed: NODE state mutation does not proceed.
- A node-reported deployment is not independently verified deployment.
- Do not expose tokens, token hashes, secrets, or private node metadata in audit metadata.
- Rollback must restore the previous Edge Function before removing the RPC action; keep historical audit rows intact.
