# I-CONNECT private endpoint security review — 2026-12-24

## Scope
Read-only inspection of Supabase project `qczsgkuqfehrrqebnrbi`, schema `ic_private`, table `agent_endpoints`.

## Findings
- Table exists with columns `agent_id` (UUID primary key), `mobile_e164`, `sip_uri`, `verified_at`, `updated_at`; FK to `public.ic_agents(id)`.
- RLS is disabled and no RLS policies are defined.
- Supabase advisor labels this critical and recommends:
  `ALTER TABLE "ic_private"."agent_endpoints" ENABLE ROW LEVEL SECURITY;`
- Independent effective-privilege inspection: `anon` has no USAGE on `ic_private`; `authenticated` has USAGE; neither `anon` nor `authenticated` has effective table privileges on `ic_private.agent_endpoints` (no SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER privilege was returned). No matching public function definitions referencing `agent_endpoints` were found in the database.
- Therefore the advisor's blanket statement that the table is currently fully exposed is not supported by the effective privilege checks performed. Direct client access was not demonstrated. The disabled RLS remains a defense-in-depth gap if future grants or privileged paths are introduced.
- A full non-system schema inventory was requested; the returned advisory still identifies only this RLS-disabled table. The full metadata response was very large and truncated in the inspection display, so this is not a complete policy audit of all application schemas.

## Decision
No SQL changes made. Do not enable RLS without first defining and validating the intended service-only or owner-scoped policy and checking application callers. No blanket grants or revokes.

## Next actions
1. Search the I-CONNECT source repositories for callers of `ic_private.agent_endpoints` and identify intended access path.
2. If service-only, define the minimal policy/access boundary and test service-role and authenticated behaviour in a migration preview.
3. Run Supabase advisors and targeted positive/negative access tests before any approved production migration.
