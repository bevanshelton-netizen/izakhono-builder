# IZAKHONO Infrastructure Execution Update — 26 December 2026 (continued)

## New verified NODE01 runtime evidence
Read-only inspection of IZAKHONO WebStart database `yfawrenhudjomhnglfhq` found the singleton row in `public.node01_control_state`:
- id: `NODE01`
- role: `software-defined-control-plane`
- identity_status: `registered`
- control_plane_provider: `IZAKHONO WebStart Supabase Edge Runtime`
- host_dependency: `none`
- execution_status: `worker-attached`
- worker_status: `online`
- public_status: `not-live`
- metadata confirms laptop_dependency=false, external_compute_worker_attached=false, software_runtime_worker_attached=true, software_runtime_worker_status=healthy, control_plane_worker_status=healthy, and allowlisted software tasks only.
- Last persisted software runtime heartbeat: `2026-12-26T09:55:13.009Z`.

This supersedes any broad statement that NODE01 has no worker attached. NODE01's general allowlisted software worker is attached and healthy. It does not prove a Kora workload executor is attached or that NODE01 is publicly live.

## Runtime execution evidence
Read-only inspection of `one.node_jobs` and `one.node_job_events` found one completed job:
- node_id: NODE01
- task: `node.inspect`
- status: `succeeded`
- attempts: 1
- correlation_id: `node01-runtime-v1-smoke`
- lease_owner: `node01-software-runtime`
- lease event and success event persisted on 2026-12-16.
No other node job records were returned. This is genuine historical evidence of the allowlisted node.inspect worker lifecycle, not evidence of a Kora workload deployment.

## WebStart control-plane RPC verification
Retrieved full definitions for:
- `public.iz_one_node_control(text,text,jsonb)`
- `public.iz_one_node_jobs_control(text,text,uuid,jsonb)`

Both functions exist, are not SECURITY DEFINER, and have execute ACLs for `service_role` and `postgres` only. Both explicitly check `current_user = 'service_role'`. The node control RPC handles service overview, node registry, credentials and events. The jobs RPC handles list/create/activate/approve/cancel/claim/finish and agent credential operations. It calls `one.claim_node_job` and `one.finish_node_job` for lease lifecycle. This confirms a native IZAKHONO job-control path exists; no external runtime or endpoint needs to be invented.

## IZAKHONO ONE 400 diagnosis — refined
- Confirmed deployed `izakhono-one-api` function ID `973dab36-c67f-4e74-b10d-b7b380394b55`, version 39.
- Source shows the generic catch logs a request ID and generic class but responds HTTP 400 for every thrown error. Authentication resolver emits explicit safe error codes for invalid/missing session, unverified email, missing link requiring existing owner credential, credential/email mismatch, recovery failure, inactive account and identity mismatch.
- SQL confirms both node RPCs exist and are executable only by service_role; source's node adapters call them using the server secret.
- Corrected log discovery: unified logs sources are `edge_logs`, `function_edge_logs`, `function_logs`, `pgbouncer_logs`, `postgres_logs`. The prior empty lookup was caused by using a non-existent table name in the unified log query.
- Current retained logs show no edge request path for `/functions/v1/izakhono-one-api` and no matching `api_request_failed`, `command_overview`, or `owner_auth` event. Therefore the earlier HTTP 400 has not been reproduced in the available log window and cannot be attributed to a specific failing code path. The function runtime has recent boot/shutdown entries for v39 but those do not establish request handling.
- Edge logs also show repeated PostgREST 401 / `PGRST303` calls to unrelated `one_launch_interest` and `one_pilot_feedback` resources from Deno clients. These records are not tied to the API v39 function ID or Command Centre path; do not infer they caused the Command Centre 400.
- No owner token, JWT, service credential or secret was requested, exposed or changed.

## Kora workload distinction
- The Builder's `kora-workload-execution` task remains `blocked`, historical attempts 1,826, owner gate `runtime-executor-attachment-required`, selected logical node `snode-3e4df75d-9bc`, image build pending and acceptance not verified.
- The existing NODE01 worker supports the allowlisted `node.inspect` task. It is not yet a proven container/image executor for the Kora Next.js workload. Do not conflate those execution classes or enable local Docker.
- Do not reset the blocked task, start retry loops, mutate job state, or create a workload job until a distinct Kora runtime executor contract is implemented and verified.

## Actions this cycle
- No production code or configuration changed.
- No SQL writes, migrations, credential rotation, node job creation, task-state changes, external infrastructure, service restoration, promotion, DNS/legal/financial action.
- All work was read-only diagnostics.

## Verification
- NODE01 software identity and worker attachment: PASS.
- NODE01 persisted heartbeat: PASS.
- Historical allowlisted `node.inspect` lease/finish lifecycle: PASS.
- Native node/job control RPC definitions and service_role-only ACL: PASS.
- Kora workload executor attachment: NOT VERIFIED / BLOCKED.
- API v39 400 cause: NOT REPRODUCED; no matching API route request in current edge-log query.
- Owner auth bypass: none.

## Exact next actions
1. Add a request-level diagnostic to the API v39 owner/command path that records a safe error code, action and request ID without logging tokens, email addresses, JWTs, database payloads or raw provider errors. Return 400 only for malformed/unsupported client input; 401/403 for authentication/authorization; 409 for owner-link precondition; 5xx for internal/backend failures. Add tests for every branch before deploying.
2. Verify the Command Centre calls the intended API v39 URL and action; reproduce with an actual owner session only when the user completes the secure owner sign-in/claim flow. Do not fabricate or bypass credentials.
3. Build the Kora workload executor as a distinct allowlisted software worker using the existing `one.node_jobs` claim/finish lifecycle and WebStart Edge Runtime. First define job input/output schemas, lease ownership, idempotency, signed node identity, workload image provenance and safe health check. Contract-test without running a local container or changing task state.
4. Continue acceptance checks for FORTRESS, Creator Studio, Kora, THE BUSINESS OF MUSIC, EDU-BUILD and remaining authorised projects.
