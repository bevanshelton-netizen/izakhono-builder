# IZAKHONO DEBT MANAGEMENT

A compliance-first debt-management product of IZAKHONO AFRICA (PTY) LTD.

**Positioning:** Debt recovery. Built on trust.

## Product surfaces
- Public website: this directory's `index.html`.
- IZAKHONO DEBT OS: planned authenticated creditor and internal case-management workspace.
- IZAKHONO DEBT CARE: planned debtor self-service portal for statements, disputes and payment-arrangement requests.

## Initial markets
1. Education and training institutions.
2. Property managers, rental portfolios and body corporates.
3. SMEs and commercial invoice creditors.

## Current release status
This branch contains a static public-facing MVP and implementation specifications. It is not a production debt-collection system, does not accept real debtor information or payments, and does not represent that IZAKHONO or its personnel are registered with the Council for Debt Collectors (CFDC).

## Safety gates before live collections
- Verify company, director, officer and collector registration requirements with the CFDC and complete all applicable registrations.
- Obtain South African legal review of creditor mandates, permissible fees, trust-account obligations, notices, prescription controls, complaints and debt-sale restrictions.
- Implement POPIA-compliant privacy notices, lawful-basis assessment, access control, retention, data-subject request handling and breach response.
- Complete security review, audit logging, backup/restore testing and payment-provider reconciliation testing.
- Use only authorised creditor mandates and validated account records; quarantine disputed, prescribed or legally uncertain matters.
- Obtain creditor and operational acceptance before enabling production workflows.

## Build principles
- IZAKHONO-owned-first, provider-neutral and independently deployable.
- NODE01 is a logical software identity, not a physical machine.
- No tracking pixels, advertising IDs, profiling or analytics beacons.
- No production secrets or real debtor data in source control.
- No public-live claim until DNS, HTTPS, intended-content and acceptance evidence exist.

## Run locally
Open `index.html` in a browser. The page uses only local HTML, CSS and JavaScript and requires no third-party scripts or fonts.

## Creditor reporting runtime (development integration)

- `src/postgres-creditor-reporting-adapter.ts` provides a PostgreSQL adapter for the aggregate creditor dashboard. It opens one database transaction, sets `app.tenant_id` and `app.actor_id` with transaction-local `set_config`, performs a parameterised tenant-scoped report query, inserts the audit event, and commits only if the reporting handler succeeds.
- A failed report or failed audit write aborts the transaction. The adapter releases the connection on both success and failure.
- The adapter is dependency-injected and does not bundle a database driver. Supply a PostgreSQL pool configured with a dedicated non-superuser, `NOBYPASSRLS`, non-table-owner application role. Never use the schema owner or a superuser as the application credential.
- The server must inject a real identity-provider session resolver. This repository does not yet supply production authentication, MFA, session issuance, secrets management or a deployable HTTP route.
- The dashboard selects cases by creation date, reports current account verified balances for those cases, and sums payment ledger entries posted within the requested report period. A missing verified balance fails closed instead of being treated as zero. Confirm the accounting meaning and currency treatment of these source fields with finance/legal owners before operational use.
- Adapter tests use a fake PostgreSQL connection and verify parameterised tenant scope, transaction-local context, audit-before-commit, rollback on audit failure and refusal of malformed UUID session identifiers. They do not replace integration tests against a real PostgreSQL server.

- `src/creditor-reporting-http.ts` exposes a framework-neutral GET handler with no-store response headers. It accepts only the report date range; query-string tenant, actor and role fields are ignored. The hosting application still has to mount this handler behind the trusted session resolver and same-origin security controls.


## Authentication and MFA status

The authentication and MFA implementation contract is in AUTHENTICATION-AND-MFA.md. A pure post-verification session policy and tests are present, but no credential provider, MFA enrollment/verification service, session issuer or production identity resolver is implemented. The private DEBT OS remains blocked until the integration acceptance tests and security review in that contract pass.
