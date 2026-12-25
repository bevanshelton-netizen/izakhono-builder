# IZAKHONO Portfolio Execution Checkpoint — 25 December 2026

## Scope
Resumed the authorised portfolio completion programme from the 24 December checkpoints. Inspected the owned IZAKHONO Builder repository, WebStart Edge Functions and database routines, and the Kora public site/repository before considering external infrastructure.

## IZAKHONO ONE / WebStart owner and Command Centre diagnostics
- WebStart project `yfawrenhudjomhnglfhq` remains the active database target for IZAKHONO ONE.
- Read-only inspection of Edge Function `izakhono-one-api` v39 confirms `service_overview` is dispatched through `public.iz_one_node_control(text,text,jsonb)`; node-job operations use `public.iz_one_node_jobs_control(text,text,uuid,jsonb)`.
- Both control functions exist in the database. This rules out a simple missing-RPC explanation but does not establish that each action/payload/permission path succeeds.
- Function-edge logs for the inspected window show four `GET /functions/v1/izakhono-one-api?command_centre=1` requests, all HTTP 200 (latest 2026-12-25 02:42:12 UTC). No HTTP 400 entry for this function was present in the returned function-edge log window. The actual reported 400 is therefore not yet reproduced or attributable.
- Owner resolver continues to require a verified Supabase session and the secure existing owner-token claim path for first-time linking. No auth bypass, credential change, RPC call, or production setting change was made.
- Next: inspect the exact SQL definitions and grants for the two control RPCs, then reproduce the owner-authenticated Command Centre request through a supported owner session and capture its response and correlated logs. Keep secrets out of source and chat.

## Kora workload execution / NODE01
- Re-read `autonomy/state.json`: `kora-workload-execution` is already `blocked`, attempts 1826, `ownerGate=runtime-executor-attachment-required`, `retryAt=null`, acceptance not verified.
- `autonomy/runner.mjs` explicitly excludes `blocked` tasks from selection. This task is not being retried by the current runner; the old attempt count is historical churn, not progress.
- `autonomy/node-adapter.mjs` runs the Kora executor, but `autonomy/kora-workload-executor.mjs` defaults to dry-run unless `IZAKHONO_DRY_RUN=false`; non-dry-run uses Docker CLI and checks for a prebuilt image. Do not run this on an arbitrary CI host or treat it as NODE01. NODE01 remains a software-defined infrastructure identity.
- No state mutation was needed: the repeated retry loop is already stopped by the blocked terminal state. Next: implement/verify an explicit owned Software NODE runtime-executor binding and image provenance, then transition the task only through a documented state change with runtime and health evidence.

## Kora public revenue policy discrepancy
- Fresh public lookup on 25 December 2026 confirms the live [Kora FAQ](https://streamkoraafrica.com/faq) still states 70% Producer/Rights Holder and 30% Kora for eligible film submissions.
- Repository tree inspection found no FAQ-named page source in `kora-network/app`; the live page source has not yet been traced. No signed creator agreement was reviewed in this run.
- Do not silently change public or contractual terms to 90/10. Next: trace the deployed FAQ route/content source and compare it with the exact signed agreement template and applicable creator cohort before requesting owner/legal confirmation.

## Verification and change record
- Read-only SQL confirmed the control RPCs exist.
- Function-edge log search returned HTTP 200 Command Centre probes and no matching 400 record in the queried window.
- Builder state inspection confirmed Kora workload execution is terminally blocked, not in a live retry loop.
- No production database, Auth, RLS, grants, Vercel environment, DNS, deployment target, payment setting, legal term, or customer data was changed.
- No production deployment was promoted. No inactive Supabase project was restored and no cost incurred.

## Exact next actions
1. Read the SQL definitions/grants for `iz_one_node_control` and `iz_one_node_jobs_control`; validate the service overview and node-job actions without executing state-changing RPCs.
2. Trace the actual deployed Kora FAQ source and review the signed creator agreement model; leave the 70/30 wording unchanged until confirmed.
3. Bind Kora to a verified IZAKHONO-owned Software NODE runtime executor, then run image/runtime/health and routing acceptance.
4. Continue acceptance checks for FORTRESS, Creator Studio, IZAKHONO ONE, the book fulfilment, EDU-BUILD and remaining portfolio projects. A READY build alone is not acceptance.
