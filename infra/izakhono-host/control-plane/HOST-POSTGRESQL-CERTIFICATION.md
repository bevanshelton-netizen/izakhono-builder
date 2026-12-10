# IZAKHONO HOST PostgreSQL isolation certification

**Status: automated against an ephemeral CI database; no persistent database is provisioned or connected.** The GitHub Actions workflow creates a disposable PostgreSQL 16 service database for each run, applies the additive HOST migration, creates a non-login `NOSUPERUSER NOBYPASSRLS` application role with minimum grants, runs the certification script, and discards the service database when the job ends. This does not certify any production or persistent HOST database.

## Preconditions
1. Provision a brand-new, isolated non-production PostgreSQL database. Do not use the existing Supabase project or any production database.
2. Review and apply `migrations/001_host_tenant_project_foundation.sql` only to that explicitly approved test database.
3. Create a dedicated application role that is `NOSUPERUSER`, `NOBYPASSRLS`, not the owner of HOST tables, and not a member of broad roles such as `pg_read_all_data`.
4. Grant only schema usage and the minimum required SELECT permissions on tenants, memberships and projects. For audit events, grant INSERT and SELECT only; do not grant UPDATE, DELETE, TRUNCATE, table ownership, or role membership that bypasses RLS.
5. Keep the owner/migration credential separate from the application credential. Do not store either credential in this repository or ChatGPT.

The automated CI suite is `tests/rls-certification.sql`. It is run against the disposable PostgreSQL 16 service database described above. The script `tests/rls-certification.sql` creates fixed tenant A/B fixtures, switches to the app role, explicitly clears the transaction-local identity before the missing-identity test, verifies tenant-scoped membership/project/audit reads, tests a valid audit insert plus actor-mismatch and suspended-member denials, and checks that the application role has no audit UPDATE/DELETE/TRUNCATE or tenant/membership/project mutation privileges.

Run from the control-plane directory against the isolated database only:

```sh
psql "$HOST_CERT_DATABASE_URL" -v app_role=izakhono_host_app -f tests/rls-certification.sql
```

The script uses a transaction and ends with ROLLBACK so test fixtures are not persisted. It must be reviewed against the exact database role/grants before use. The same script is executed automatically in CI. A successful CI run validates only the disposable test database and does not establish production database security, production credentials, application identity middleware, backup/restore, or operational recovery.

## Required additional evidence
- Confirm the app role does not own protected tables and has no `BYPASSRLS`, superuser, or broad data-reader membership.
- Test a second tenant identity and prove cross-tenant rows are invisible.
- Test revoked and suspended memberships, malformed identity, and missing transaction identity.
- Verify the audit table has no UPDATE/DELETE/TRUNCATE grants and no application role can alter or delete rows; verify tenant, membership and project tables are read-only to the runtime role.
- Test backup/restore and credential revocation.
- Have an independent reviewer inspect RLS policies, grants, the identity middleware and SQL injection boundary.

## Security limitation
`app.izakhono.user_id` is a transaction-local custom PostgreSQL setting, not a cryptographically authenticated identity. Any party with the database credential can set it. It is safe only as defense in depth when credentials are strictly server-side, SQL is parameterized, arbitrary SQL execution is prevented, and the application authenticates/authorizes the principal before opening the transaction.
