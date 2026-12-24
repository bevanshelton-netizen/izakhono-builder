# IZAKHONO Portfolio Execution Checkpoint — 24 December 2026

## NODE01 / Builder
- Reaffirmed from `bevanshelton-netizen/izakhono-builder` README and runtime docs: NODE01 is a logical software/runtime identity, never hardware. Owned-first runtime remains the architecture; no external infrastructure was added.
- Inspected `autonomy/runner.mjs`, `autonomy/node-adapter.mjs`, `autonomy/kora-workload-executor.mjs`, `autonomy/wait-backoff.mjs`, and `autonomy/state.json`.
- Finding: Kora executor defaults to dry-run; dry-run returns `execution-plan-ready`, which the node adapter translates to `waiting` with `kora-runtime-executor-not-attached-to-selected-node`. Runner retries waiting tasks after backoff. This cannot produce a running container or image evidence.
- Safe repair: changed only `autonomy/state.json` task `kora-workload-execution` from `waiting` to terminal `blocked`, with owner gate `runtime-executor-attachment-required`, retryAt null, and evidence unchanged (`image-built` still pending). This prevents the 1,826-attempt retry loop; it does not claim Kora runtime execution.
- Commit: `8cbe8428603a7f7ab622ed667cf62ed9d0520a35`. Verified by re-fetching main: status `blocked`, exact reason persisted.
- Next: attach a verified executor to an eligible Software NODE, build/publish the Kora image, then record container, health, public-route, TLS and rollback evidence before reopening the task.

## IZAKHONO ONE / WebStart diagnostics
- Supabase `IZAKHONO WebStart` (`yfawrenhudjomhnglfhq`) is `ACTIVE_HEALTHY`; `izakhono-one-api` v39 and `izakhono-one-hub` v31 are ACTIVE.
- Owner resolver requires a verified Supabase email and existing account link; first link requires the original ONE owner token and rotates it via service-role-only `iz_one_owner_recover`. No authentication bypass was made.
- Confirmed `public.iz_one_node_control`, `public.iz_one_node_jobs_control`, and `public.iz_one_owner_recover` exist. The `one` schema has `node_registry` and `node_jobs` (one row each), plus seven service contract and seven runtime-state rows.
- Last-24-hour function-edge log query for the API found four requests, all HTTP 200, and no HTTP 400 entries. This does not establish the cause of the earlier reported 400; no authenticated owner-session or command-overview end-to-end test was performed.
- Next: reproduce only through the owner-authenticated UI with the owner’s verified session/claim credential; correlate request ID, Edge response and RPC result. Do not alter auth.

## Kora policy / release
- Public FAQ at https://streamkoraafrica.com/faq currently says 70% Producer/Rights Holder / 30% Kora for eligible content under the Film Submission Agreement.
- The production commit `97473dbb408a2b8433c9941fd221d7f593f9dd81` and current main tree have no FAQ route/source file. The current Creator Agreement source describes creator monetisation as governed by a separate commercial schedule and does not set a percentage.
- Therefore the live FAQ source and the applicable signed Film Submission Agreement schedule remain untraced. Do not silently change the 70/30 legal text to 90/10. Next: owner/legal confirmation that 90/10 applies to this specific film agreement, then trace/repair the actual served FAQ source and align the signed schedule.
- Production deployment `dpl_Hw8gnqXk7Yi2uaKYxmSmZZT8obgY` remains READY, target production, alias `streamkoraafrica.com`. Preview `dpl_yURCR1FnPhne96qwRefAgxvBRz5N` is READY but target null; not promoted.

## Critical WebStart security finding
- Supabase table audit reports 20 `private` schema tables with RLS disabled; a separate read-only `pg_policies` query found no policies in that schema. Affected data families include social OAuth connections/provider apps, owner allowlists/keys, and FORTRESS/Sentinel event, risk, prediction, remediation, execution and learning records.
- No SQL was applied. Enabling RLS without a reviewed access model may block legitimate service paths. Next: review schema exposure, service-role-only access patterns, and least-privilege policies; then enable RLS with tested policies. See Supabase RLS documentation: https://supabase.com/docs/guides/database/postgres/row-level-security.

## Current deployment / service snapshot
- IZAKHONO ONE: READY production deployment `dpl_CWBG24AP6As42Wibuxj9m13RH6q1`; custom domain `one.izakhono.africa`; SSO protection on previews.
- Creator Studio: latest `dpl_71QiwJno8CsFw3jXFSVTKQF67Yb6` READY production, project `live=false`, SSO protection `all_except_custom_domains`; only Vercel domains listed.
- THE BUSINESS OF MUSIC: `dpl_AxAVKB1ihyezGAStqTD1gDmyFjL2` READY production; book-length and toolkit sales-page claims still need manuscript reconciliation and iKhokha fulfilment test.
- EDU-BUILD: candidate `dpl_3LXk7eSHdpnigU9LXo5zLgizvCXS` READY, target null; do not promote until acceptance and domain mapping checks pass.
- THE CHANCELLOR: `dpl_2X7MqDF8NCWHmXWhjJosoaDoaLbY` READY production, SSO protection `all_except_custom_domains`.
- FORTRESS: `dpl_GMuDSGvwyw2u7C5uP27rxyxUh3dA` READY production, SSO protection `all_except_custom_domains`. Separate FORTRESS Intelligence project has a newer READY production deployment but project `live=false` and SSO protection `all_except_custom_domains`; keep identities distinct.
- FAISReady and EDU-BUILD Institute 360 Supabase projects remain INACTIVE. No restoration or cost incurred.

## Cycle result
- Safe implementation: Kora retry loop stopped and persisted.
- Verification: GitHub state re-fetched; WebStart schema/RPC/log checks completed; current Vercel project/deployment identities re-read; public Kora FAQ rechecked.
- No production promotion, DNS change, payment, legal-term change, inactive-project restoration, or destructive database mutation performed.
