# IZAKHONO Execution Checkpoint — 24 December 2026 (WebStart Security + Book Fulfilment)

## WebStart database
- Project `yfawrenhudjomhnglfhq` rechecked as `ACTIVE_HEALTHY`; read-only database calls now succeed.
- All 20 identified `private.*` tables still have RLS disabled. This is NOT, by itself, proof of exposure: `private` schema USAGE is false for both `anon` and `authenticated`; direct privileges for both roles on all 20 tables are false. Do not apply blanket RLS as a purported emergency fix. Keep the private schema inaccessible to client roles and review service-role access / future default grants.
- Current advisor count: 9 SECURITY DEFINER functions executable by `anon`; 57 SECURITY DEFINER functions executable by `authenticated` (the count may overlap). Supabase documentation explains these functions run with owner privileges and must be reviewed individually. Avoid blanket REVOKE because some are intentional public endpoints and some are auth-protected operations.
- Reviewed function definitions:
  - `claim_paid_website_order(text,...)` requires authenticated user, verified email, matching customer email, paid iKhokha order, fixed offer/amount/currency and queued provisioning state.
  - `commerce_create_order(...)` is a public checkout endpoint with input validation, active-business/product checks, database-derived prices and per-identity throttling.
  - `claim_business_of_music_download(text)` and `issue_business_of_music_download(text)` require matching verified successful iKhokha receipt, fixed R149 price/currency, non-test order and ready fulfilment state; token is random, hashed and short-lived.
  - `consume_business_of_music_download(text)` requires a valid unexpired unused one-time token and marks it consumed.
  - `sheltonair_api(text,text,jsonb)` allows public enquiry action; all other actions require an active token hash in `sheltonair.admin_access`. Public enquiry is not a booking/commitment. Its consent capture currently records a boolean but does not reject false; legal/privacy review required before changing.
  - `provisioner_owner_control(...)` validates the supplied token hash against an active account and scopes jobs to that account.
  - `doxa_submit_pilot_lead(...)` requires consent, validates fields, uses honeypot and email throttling.
  - `iz_connect_submit_lead(...)` validates and throttles by email.
  - `submit_faisready_merch_order(...)` is an intentionally public order-intake endpoint with fixed SKU pricing, strict quantity/size validation and rate limits; confirm downstream payment is separate.
- 57 authenticated-function findings need function-by-function review. Many inspected functions explicitly require `auth.uid()`, owner/member scope or an operator helper; advisor warnings alone do not establish exploitable access.
- Current security issue scan also reports leaked-password protection disabled (warning). No auth setting was changed because this cycle has no safe supported Auth-config write tool.
- No production database or grants changed.

## THE BUSINESS OF MUSIC — live fulfilment verification
- Counts from production database:
  - `business_of_music_assets`: 0
  - `business_of_music_orders`: 2
  - `iz_payment_receipts` for `business-of-music`: 0
  - `business_of_music_download_tokens`: 3 total; 0 valid unused, 1 used, 2 expired.
- Both existing R149 orders are marked paid/ready but `test_mode=true`. They are test records, not proof of live customer payment.
- Since there is no book asset row and no verified live receipt, real customer fulfilment is not verified and the production download functions cannot issue a valid live token from these records. Do not claim sales fulfilment works.
- Next: locate and verify the actual approved manuscript/ebook file, confirm it is the correct THE BUSINESS OF MUSIC edition, then create the required digital asset through the supported upload/asset process only after confirming the file and storage mechanism. Run a test-mode end-to-end flow with a test receipt; separately verify real iKhokha webhook/receipt signature flow without creating or moving money.
- No book asset, order, receipt, payment or download token was inserted, changed or deleted.

## Kora / Builder
- Re-read `autonomy/state.json`: `kora-workload-execution` remains `blocked`, attempts 1826, `ownerGate=runtime-executor-attachment-required`, `retryAt=null`, selected logical node `snode-3e4df75d-9bc`, image pending, acceptance not verified.
- Runner skips blocked tasks, so no retry loop is active. Executor source defaults to dry-run unless explicitly overridden; it invokes Docker only in non-dry-run mode. Do not run it in an arbitrary CI host or treat a runner machine as NODE01. Next action is to implement/verify a supported native owned-runtime execution binding, not to flip the dry-run flag blindly.
- The latest state-only repair remains unpromoted; no customer production runtime has been claimed.

## Cycle outcome
- New useful result: corrected private-schema exposure assessment with actual schema/table privilege evidence; individually inspected public security-definer endpoints; discovered the live book asset/receipt gap.
- No destructive change, auth weakening, production deployment, DNS change, legal-term change, payment, inactive-service restore or purchase.
- Next priority: manuscript file discovery and fulfilment asset verification; then targeted function privilege remediation based on actual caller requirements; then FORTRESS deployment integration and native runtime executor design.
