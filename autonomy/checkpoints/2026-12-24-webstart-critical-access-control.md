# WebStart Critical Access-Control Finding — 24 December 2026

Project: IZAKHONO WebStart (yfawrenhudjomhnglfhq)

## Confirmed database configuration
Read-only catalog inspection confirmed these three public tables have RLS disabled and grant all four table privileges (SELECT, INSERT, UPDATE, DELETE) to both anon and authenticated:
- agent_control_dashboard — 11 rows present
- allegro_artist_booking_control — 0 rows
- allegro_creator_release_readiness — 0 rows

Columns on the two Allegro tables include artist/creator identifiers and booking, contract, payment, settlement, UPC, release and readiness metadata. The agent dashboard contains agent names/status/risk levels and execution counts. No row contents were retrieved.
No policies exist for these three tables; RLS is disabled. No table triggers were found. GitHub code search in the two connected source repositories returned no matches for these exact table names, so application dependencies are not yet established.

## Risk assessment
This is a critical access-control misconfiguration. Because these are public-schema tables and anon has full DML grants while RLS is disabled, unauthenticated API access may be possible if the project's Data API exposes the public schema and corresponding endpoints. API reachability/exploitability has not been tested. Do not state that data was accessed or exploited.
The booking-control and creator-release tables are currently empty, but the agent_control_dashboard contains 11 records. Treat dashboard contents as potentially exposed until endpoint access is tested and permissions are remediated.

## Immediate containment / remediation plan
1. Owner/security approval required before production permission changes because revoking grants or enabling RLS without application dependency analysis can disrupt services.
2. First identify exposed Data API schemas, current API routes, source references, and whether any client relies on anonymous access.
3. For each table, design least-privilege access: authenticated owner/admin policies for private data; public read-only access only if explicitly intended for a safe public projection; never anonymous write/delete on operational, booking, payment, settlement or creator-control tables.
4. Test anon SELECT/INSERT/UPDATE/DELETE and authenticated cross-user access in a safe test environment, then verify the production API after approved remediation.
5. Preserve backups and rollback plan before changes.

## Work performed
- Read-only catalog, grants, columns, row-count and trigger inspection only.
- No database, table, data, grants, RLS, authentication, production or API changes made.
- Three exact table names were searched in connected GitHub source repositories; no matches were returned.

## Related observations
The prior catalog scan showed numerous tables with RLS enabled but no policies. For those tables, PostgreSQL RLS defaults to deny access for ordinary roles; the existence of grants alone does not bypass RLS. Do not blanket-add policies or disable RLS. Review table-by-table.


## 24 December 2026 — follow-up verification (read-only)

### Corrected object classification and access-control interpretation
- The three named public objects are views, not base tables (relkind = v), and each is configured with security_invoker=true.
- Their underlying base tables have RLS enabled. This is materially different from the initial view-level flag reading; PostgreSQL does not apply RLS directly to views.
- The agent dashboard view depends on agent_definitions and agent_runs. agent_definitions has an explicit public SELECT policy; agent_runs has an owner-only policy requiring auth.uid() = owner_id.
- The Allegro booking view depends on allegro_artist_bookings, allegro_artist_settlements, and allegro_collaborate_booking_requests. Booking/settlement SELECT policies are authenticated-user-only and require the row user_id to match auth.uid(); booking-request policies restrict reads/updates to participants and inserts to the owner.
- The Allegro release readiness view depends on creator-owned release, track, credit and audio-asset tables. Their RLS policies require authenticated creator ownership.
- Although anon has broad SQL privileges on the three view objects, security-invoker semantics apply caller permissions and underlying RLS. The inspected base tables show no anon UPDATE or DELETE privileges; anon SELECT is filtered by the underlying RLS policies, and owner-only policies are scoped to authenticated users.
- This read-only review therefore does not establish that anonymous users can read booking/settlement/creator records or mutate the underlying records. Do not label these views as confirmed exploitable from the metadata alone. A controlled API-level test and review of the exact view definitions/underlying grants remain appropriate before declaring the issue closed.
- The broad catalog scan showed zero ordinary public-schema base tables without RLS among 833 tables. Some other non-public schemas contain tables without RLS, but the catalog review found no anon SELECT/write privileges on those objects in the reported schema aggregates. Database-internal schemas and extension-owned objects must be assessed separately, not treated as public API exposures.
- No data rows were fetched in this follow-up; no database, table, view, policy, grant, API setting, or deployment was changed.


## 24 December 2026 — Supabase security advisor follow-up (read-only)

### Security advisor results
- The WebStart security advisor reports 9 public-schema SECURITY DEFINER functions executable by anon, 57 executable by authenticated, and leaked-password protection disabled. The remediation links are the Supabase database linter rules 0028 and 0029, plus the Auth password-security guide.
- The 9 anon-executable functions are: claim_business_of_music_download, commerce_create_order, consume_business_of_music_download, doxa_submit_pilot_lead, issue_business_of_music_download, iz_connect_submit_lead, provisioner_owner_control, the SHELTONAIR owner/enquiry control function, and submit_faisready_merch_order.
- Initial source inspection indicates several are deliberately public-facing intake or commerce functions: they create unpaid order/enquiry records, require consent, verify signed iKhokha receipts before issuing book-download tokens, or require a hashed owner access token for privileged operations. This is not evidence that all nine are exploitable. Their security-definer privilege boundary still warrants individual threat-model review, input/abuse controls, and tests of negative paths.
- The book-download claim/issue functions check a successful, verified, signature-valid iKhokha receipt for the expected product, amount and currency, require the order to be paid and ready, lock the order row, and issue a time-limited token. The consume function hashes and validates a one-time token before returning the book asset. These are intentional anonymous customer flows, but must be validated end-to-end against real payment receipt behavior before activation.
- commerce_create_order and submit_faisready_merch_order create unpaid order requests; neither is proof of payment or a fulfilment authorization. DOXA and IZ Connect functions are public lead-intake paths with validation/rate limiting. The SHELTONAIR function separates public enquiry intake from owner-token-gated management. provisioner_owner_control checks a hashed access token against an active account.
- The advisor also reports 579 tables with RLS enabled but no policies, predominantly across named non-public schemas. This is not automatically a vulnerability: whether these schemas are exposed to PostgREST and whether anon/authenticated have privileges must be established per schema. Do not add broad policies or revoke privileges indiscriminately.
- Two extensions are installed in public (pg_trgm and btree_gist); this is a hygiene warning, not by itself proof of a data exposure.
- Performance advisor reports 13 multiple-permissive-policy findings and 20 duplicate-index findings. These are optimization/maintainability work, not permission changes to make blindly.
- Leaked-password protection is disabled. Enabling it is an Auth behavior change and is deferred pending review of user impact and approval.
- No functions, grants, policies, extensions, Auth settings, or database data were changed in this follow-up.


## 24 December 2026 — anon RPC and underlying-table verification (read-only)

### SECURITY DEFINER function controls
- Re-queried all public-schema SECURITY DEFINER functions executable by anon. The nine functions previously identified remain the set.
- All nine have an explicit fixed search_path in function configuration. The SheltonAir function uses pg_catalog, sheltonair, extensions; the book-token functions use pg_catalog, public, extensions; the commerce/intake functions use fixed pg_catalog/public paths. No function in this set relies on the caller-controlled default search_path.
- Book claim/issue functions both require a matching successful iKhokha receipt marked verified and signature_valid, the exact product slug, ZAR 149.00 amount, paid order state, ready fulfilment state, and a row lock. Tokens are generated from 32 random bytes, stored as SHA-256 hashes, and expire after 30 minutes. The consume function locks and marks a token used before returning the asset; a missing asset raises an exception and the transaction rolls back.
- Direct anonymous table privileges exist on the book orders, token and asset tables and selected intake/commerce tables, but those tables have RLS enabled. The book order/token/asset policies are explicitly service_role-only. The inspected DOXA lead policies allow authenticated admin reads/updates only; no anon read policy was found. Direct table grants therefore do not by themselves establish anon row access.
- The SheltonAir schema has no USAGE privilege for anon and its admin_access/cargo_requirements tables have no anon table privileges. Its public intake is mediated by the SECURITY DEFINER function; owner operations require a hashed owner token.
- commerce_create_order validates the business/customer details, finite non-negative shipping, item count, product ownership/status/currency/price, quantity bounds, and limits repeated attempts by normalized email/phone to five per hour. It creates an unpaid order only.
- DOXA and IZ Connect intake validate contact fields and apply per-email hourly throttles. FAISReady merch intake validates a caller-supplied order reference and bounded item/quantity/price catalogue, applies a per-mobile throttle, and records a not-paid request only.
- A specific SHELTONAIR intake gap is confirmed in the function body: public_enquiry accepts a request even when consent is false and stores contact_consent=false; no per-email/IP advisory throttle is present in that branch. This should be fixed before the public enquiry path is described as privacy/abuse hardened. No production change was made.

### Remaining verification limits
- No live RPC was invoked, because even apparently harmless public intake functions write lead/order records and the book claim/consume functions mutate fulfilment state.
- No customer/order/lead rows were read.
- Supabase API exposed-schema settings were not available through the connected project tools in this session; do not infer PostgREST schema exposure solely from SQL-session settings.
- Custom-domain HTTP checks through the web retrieval service were inaccessible. Vercel runtime error aggregation returned no errors for IZAKHONO ONE, PAY and NAV in the preceding 24-hour window, which is not equivalent to successful page or transaction tests.
- No database, function, permission, Auth, DNS, deployment, payment or customer-data changes were made.
