# IZAKHONO Portfolio Execution Checkpoint — 25 December 2026 (continued)

## Scope
Resume the authorised completion programme. Owned software, integrations, repositories and deployments were inspected before considering external infrastructure. NODE01 remains a software-defined identity; no physical-machine dependency was introduced.

## IZAKHONO ONE / WebStart
- Supabase project `IZAKHONO WebStart` (`yfawrenhudjomhnglfhq`) is `ACTIVE_HEALTHY`.
- Deployed `izakhono-one-api` is version 39; `izakhono-one-hub` remains active.
- Read the deployed API and `_shared/owner-auth.mjs`.
- Verified owner resolver requires a valid JWT, successful Supabase Auth identity lookup, confirmed email, and an existing `iz_core_vf_one_links` account link. First-time linking requires the existing owner credential; credential email must match the verified Supabase email. The recovery RPC is used to rotate the old token after a successful claim. No authentication bypass or token mutation was attempted.
- Found a concrete API error-classification defect: the top-level catch in `izakhono-one-api` returns HTTP 400 for every thrown exception, including owner-authentication and backend failures. This explains why the observed status alone cannot identify the cause. It does not prove which exception caused the particular earlier request.
- `command_overview` authenticates the owner, calls the `service_overview` action through `iz_one_node_control`, then reads the node registry and jobs through `iz_one_node_jobs_control`. Both RPCs exist. Their execution grants are restricted to `service_role` (and postgres), consistent with the Edge Function's server credential path.
- The owner/session request route can still fail for legitimate reasons: unverified/invalid JWT, no account link without a claim credential, owner email mismatch, inactive account, or downstream RPC/database failure.
- Attempted read-only SQL inspection of RPC definitions and unified logs; the Supabase SQL connection timed out. No SQL writes were made. Earlier log query returned no matching events, so no root exception was recovered.
- Next: repair API error classification in a reviewed change (400 only for malformed/invalid client input; 401 for missing/invalid/unverified session; explicit owner-link precondition response; 5xx for backend failures), then test unauthenticated and authenticated owner-session paths and reproduce the actual owner request. Preserve the existing secure claim flow.

## NODE01 / Kora execution
- Inspected `autonomy/runner.mjs`, `node-adapter.mjs`, `workload-scheduler.mjs`, `software-node.mjs`, `node-registry.mjs`, `kora-workload-executor.mjs`, `kora-routing-acceptance.mjs`, `engine-manifest.json`, and `autonomy/state.json`.
- Current durable state for `kora-workload-execution`: `blocked`, attempts 1,826 historical, selected logical node `snode-3e4df75d-9bc`, owner gate `runtime-executor-attachment-required`. The task is excluded by the runner's selection predicate because `blocked` is terminal for automatic selection. It is not an active retry loop.
- Scheduler previously recorded assignment `13248d33-27f3-41da-959a-75bdd1cabbdb` to that logical Software NODE. Assignment is not execution acceptance.
- Exact execution blocker: `kora-workload-executor.mjs` defaults `IZAKHONO_DRY_RUN` to true, and its execution path invokes local Docker, writes local execution state, and probes localhost. `node-adapter.mjs` launches that executor as a local child process and does not attach a verified remote/owned runtime executor to the selected node. The adapter deliberately converts dry-run output to a waiting state.
- No Docker execution, external host attachment, or NODE01-as-hardware assumption was made. Do not set dry-run false until an owned executor contract, authenticated binding, image provenance, and workload-specific health evidence are present.
- Next: define and implement a provider-neutral executor interface backed by the existing IZAKHONO WebStart runtime/control plane, with authenticated job claim/lease/finish and signed node identity; test it independently before scheduling Kora. Do not invent an endpoint or mark runtime evidence passed.

## Deployment inventory recheck
All inspected deployment records returned READY; READY is not acceptance.
- Kora: `dpl_Hw8gnqXk7Yi2uaKYxmSmZZT8obgY`, production, alias `streamkoraafrica.com`, commit `97473dbb408a2b8433c9941fd221d7f593f9dd81`.
- IZAKHONO ONE: `dpl_CWBG24AP6As42Wibuxj9m13RH6q1`, production, alias `one.izakhono.africa`, commit `ba6c81e7ebf48eecc7c4fdca8b5b5995c1ff4d5a`.
- FORTRESS: `dpl_GMuDSGvwyw2u7C5uP27rxyxUh3dA`, production, commit `3028e887eae1d8f304ae69fc384b17799b1d2686`.
- Creator Studio: `dpl_C4cXuqsEc4h5vH7UNE8C8WLZQTis`, production, commit `606f9abe57f166d0fc2d17f9cee26e063d502e6c`; previous SSO boundary remains an acceptance requirement.
- THE BUSINESS OF MUSIC: `dpl_AxAVKB1ihyezGAStqTD1gDmyFjL2`, production, commit `98930debe2f74ac9a15ad059ef91279b827d4b8a`.
- EDU-BUILD candidate: `dpl_3LXk7eSHdpnigU9LXo5zLgizvCXS`, READY but target `null`; no promotion.

## Safety and changes
- No production deployment was promoted.
- No Supabase DDL/DML, auth weakening, DNS changes, inactive project restoration, paid service, purchase, payment movement, legal terms change, or marketing publication was performed.
- No code deployment was performed in this cycle because the precise owner-session failure is not established and the SQL diagnostic connection timed out.

## Verification results
- Supabase project status: PASS (`ACTIVE_HEALTHY`).
- Edge Function source inspection: PASS.
- Owner-auth security boundary inspection: PASS; no bypass.
- RPC existence and execute ACL inspection: PASS.
- Supabase SQL function-definition/log retrieval: BLOCKED by connection timeout.
- Kora runner state-machine inspection: PASS; blocked tasks are not automatically selected.
- Kora executor attachment: FAIL / NOT IMPLEMENTED; local Docker path and dry-run default confirmed.
- Vercel deployment record inspection: PASS for six named deployments; all READY, target/domain distinctions preserved.
- Public Kora FAQ policy discrepancy (70/30 vs approved 90/10) remains unresolved; no legal wording changed.

## Exact next action
1. In the IZAKHONO-owned WebStart repository/function source, prepare a reviewed patch that distinguishes authentication/precondition/client errors from backend failures; add tests before deploying.
2. Retry read-only Supabase RPC definition and logs inspection when database connectivity is available; reproduce owner-session using the real owner session without exposing credentials.
3. Specify the authenticated owned-runtime executor protocol using existing WebStart node-job registry and RPC adapters; test the contract and lease lifecycle without invoking Docker or a physical host.
4. Continue independent acceptance checks for FORTRESS, Studio, Kora, book fulfilment, EDU-BUILD, FAISReady, EDU-BUILD 360, BEVAN SHELTON and THE CHANCELLOR. Preserve inactive-service cost gates and do not promote candidates without acceptance evidence.
