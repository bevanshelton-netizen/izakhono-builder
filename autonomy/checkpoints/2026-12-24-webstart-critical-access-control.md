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
