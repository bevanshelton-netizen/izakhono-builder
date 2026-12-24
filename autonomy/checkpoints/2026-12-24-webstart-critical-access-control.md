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
