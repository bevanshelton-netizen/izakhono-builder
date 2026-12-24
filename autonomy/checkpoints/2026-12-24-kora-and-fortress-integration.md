# IZAKHONO Portfolio Checkpoint — 24 December 2026 (Kora integration + I-CONNECT access review)

## Kora production integration defect
- Vercel team scope confirmed: `team_XSHdQaQxmXGD1HlK2E4nehif`.
- Kora Vercel project: `prj_hnGyTVKjP7GzAlAAA4LmEQ2BdgEZ`, latest candidate `dpl_yURCR1FnPhne96qwRefAgxvBRz5N` READY but target=null; canonical public domain `streamkoraafrica.com`; project reports `live=false`; SSO protection `all_except_custom_domains`.
- Runtime error monitor for last 7 days reports four failures on `/legal/creator-agreement/accept`, last at 2026-12-22T17:44:11Z, error: missing `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Last affected production deployment is `dpl_Hw8gnqXk7Yi2uaKYxmSmZZT8obgY`.
- Read-only Vercel production env inventory contains only three keys: `NEXT_PUBLIC_APP_URL`, `IKHOKHA_APP_SECRET`, `IKHOKHA_APP_ID`; hiddenProductionEnvCount=0. No Supabase URL/key, Cloudflare Stream credentials, PayFast credentials or KORA_INTERNAL_API_SECRET is configured in this Vercel project's production environment. Do not infer blank secret values from decrypted=false; the variables exist but values were not exposed by the listing.
- Kora source confirms the route calls `createClient()` and fails fast without Supabase URL + publishable/legacy anon key. `.env.example` expects schema `kora`; the app uses the same schema on browser/server.
- Crucial source-of-truth: `kora-network/PRODUCTION_INSTANCE.md` explicitly pins Kora's Supabase project to ref `pcvjxvhyvuqvwjbsusmq`, URL `https://pcvjxvhyvuqvwjbsusmq.supabase.co`, and requires the readiness gate to reject any other project. `kora-network/DEPLOYMENT.md` describes the dedicated production database. `build-shared-supabase-bootstrap.mjs` is an alternative isolated shared-schema bootstrap, but is not the selected production mapping in PRODUCTION_INSTANCE.md.
- Supabase connector project access to `pcvjxvhyvuqvwjbsusmq` returned permission denied; it is not among the four projects visible in the connected organization. Do NOT substitute I-CONNECT or WebStart, and do not set a guessed URL/key. Exact next action: restore authorized access to the explicitly pinned Kora Supabase project or have the owner provide a verified public publishable key through the secure Vercel environment workflow. Never request or transmit the secret/service-role key in chat. Then run migration inventory, schema version 24 shared/14 dedicated alignment as appropriate to the chosen project, Auth callback and full readiness acceptance before production deployment.
- No Kora environment variables, Supabase settings, domains, DNS, payments or deployment targets changed.

## I-CONNECT FORTRESS security advisor
- I-CONNECT project `qczsgkuqfehrrqebnrbi` is ACTIVE_HEALTHY and includes FORTRESS, I-CONNECT, payment and IPTV schemas. Kora's intended `kora` schema is absent from both I-CONNECT and WebStart; I-CONNECT has `iptv_private` tables and existing Kora/TV-adjacent assets, but that does not override Kora's pinned production project ref.
- Supabase security advisor identifies one RLS-disabled table: `ic_private.agent_endpoints`.
- Verified read-only privileges: `anon` has no schema USAGE and no table privileges; `authenticated` has schema USAGE but no direct table privileges; RLS is disabled. Current exposed-schema config query returned null (not a reliable exposure map). This is not evidence of direct client table access, but the advisor warning remains and must be surfaced.
- Supabase advisor explicitly requires owner decision before applying `ALTER TABLE "ic_private"."agent_endpoints" ENABLE ROW LEVEL SECURITY;` and policy design; do not auto-apply. Exact next action: inspect all callers/SECURITY DEFINER paths and decide whether to enable RLS with appropriate service-role-only policy or revoke schema USAGE from authenticated; owner/security approval is required before migration.

## FORTRESS / Creator Studio / ONE / EDU-BUILD / Chancellor deployment metadata
- Vercel project API reports `live=false` for these project records despite READY production or preview deployments. Do not translate READY into public acceptance.
- `shelton-fortress` project `prj_BzXUa8HZUtQA3g55gcbmZISqRrfd`: latest deployment `dpl_GMuDSGvwyw2u7C5uP27rxyxUh3dA` READY production, no custom domain listed, SSO protection all_except_custom_domains.
- `izakhono-creator-studio` project `prj_EOvP8N9Beyv1Bj9GF6sICbTAvKYq`: latest `dpl_71QiwJno8CsFw3jXFSVTKQF67Yb6` READY production, only Vercel domains listed, SSO protection all_except_custom_domains.
- `izakhono-one` latest `dpl_CWBG24AP6As42Wibuxj9m13RH6q1` READY production, custom domain one.izakhono.africa, SSO preview-only.
- `edu-build-institute` latest `dpl_3LXk7eSHdpnigU9LXo5zLgizvCXS` READY target=null, custom domain digitalfutures.edubuildshelton.org.za is listed; no promotion.
- `the-business-of-music` latest `dpl_FL7PB8f6ymKgV8mBiqGmu7e1kFPy` READY production, SSO disabled; product asset/fulfilment remains blocked as separately recorded.
- `the-chancellor` latest `dpl_2X7MqDF8NCWHmXWhjJosoaDoaLbY` READY production, no custom domain listed, SSO all_except_custom_domains.
- Runtime error monitoring over 7 days: no errors found for Creator Studio, FORTRESS, IZAKHONO ONE. Kora has the missing Supabase config error above. Absence of runtime errors is not functional acceptance.
- Vercel deployment detail lookup by legacy deployment IDs returned 404; project metadata was read successfully with the correct team scope. Do not infer deployment history beyond the project records.


## 24 December 2026 — follow-up verification

### KORA pinned project and Vercel configuration
- Re-listed all Supabase projects available to the connected organization. The list contains FAISReady, Edu-Build Institute 360, I-CONNECT and IZAKHONO WebStart only. The pinned KORA production ref `pcvjxvhyvuqvwjbsusmq` is absent. Its project URL/key therefore cannot be safely provisioned from this connection. No substitute project or guessed key was used.
- Re-read KORA production environment-variable inventory with decryption disabled. The only production keys remain NEXT_PUBLIC_APP_URL, IKHOKHA_APP_SECRET and IKHOKHA_APP_ID. The two iKhokha entries are present as sensitive variables but their values were not inspected. There is no Supabase URL/publishable key in the listed environment.
- The project cannot be treated as production-ready until authorized access to the pinned Supabase project is restored and the missing public client configuration is supplied through a secure environment workflow, followed by a new build and route acceptance. Do not paste service-role credentials or secrets into chat.

### SHELTONAIR public enquiry consent finding
- Re-read the full `public.sheltonair_api(text,text,jsonb)` SECURITY DEFINER function definition from WebStart. The public_enquiry branch validates required company/contact/route/commodity fields, applies a website honeypot, writes cargo enquiry data and records `contact_consent`.
- It currently uses `coalesce((p_payload->>'consent')::boolean,false)` when inserting, but does not reject a missing or false consent value. It also has no visible per-email/IP rate throttle in the public_enquiry branch. This is a confirmed privacy/abuse-hardening gap.
- Recommended narrow correction: reject the public_enquiry action unless consent is explicitly present and parses to true; add a bounded per-normalized-email throttle (and edge-layer IP throttle where available); add negative-path tests proving missing, false and malformed consent create no row. Preserve the honeypot's non-disclosing response. Review retention and contact-purpose wording before release.
- No function replacement, migration, grants, data, or production setting was changed. The correction is documented for a reviewed, approved release rather than silently altering the live RPC.

### Builder and architecture verification
- IZAKHONO Builder CI completed successfully for commit `a7cd92325f0b0b7ea057dc208885dc523ffcb47c` on 24 December 2026.
- NODE01 Architecture Invariant completed successfully for the same commit.
- This is repository CI/architecture validation only; it does not prove the KORA runtime executor or production route has been deployed and accepted.
