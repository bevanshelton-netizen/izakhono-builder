-- IZAKHONO ONE PostgREST schema exposure gate.
-- PROPOSAL ONLY: do not apply to the live Supabase project without explicit owner approval.
-- Read-only inspection on 2026-12-07 found authenticator.pgrst.db_schemas currently
-- set to public,graphql_public,storage,identity; schema one is not exposed.
-- This proposal exposes schema one to PostgREST routing only after privilege/RLS preflight.
-- It does NOT grant table or function privileges to anon/authenticated.

do $preflight$
declare
  v_unsafe_table text;
begin
  if not exists (select 1 from pg_namespace where nspname = 'one') then
    raise exception 'one_schema_missing';
  end if;

  if has_schema_privilege('anon', 'one', 'USAGE')
     or has_schema_privilege('authenticated', 'one', 'USAGE') then
    raise exception 'public_roles_already_have_one_schema_usage';
  end if;

  select n.nspname || '.' || c.relname
    into v_unsafe_table
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'one'
     and c.relkind in ('r', 'p')
     and (
       c.relrowsecurity is not true
       or has_table_privilege('anon', c.oid, 'SELECT')
       or has_table_privilege('anon', c.oid, 'INSERT')
       or has_table_privilege('anon', c.oid, 'UPDATE')
       or has_table_privilege('anon', c.oid, 'DELETE')
       or has_table_privilege('authenticated', c.oid, 'SELECT')
       or has_table_privilege('authenticated', c.oid, 'INSERT')
       or has_table_privilege('authenticated', c.oid, 'UPDATE')
       or has_table_privilege('authenticated', c.oid, 'DELETE')
     )
   limit 1;

  if v_unsafe_table is not null then
    raise exception 'one_schema_table_security_preflight_failed: %', v_unsafe_table;
  end if;

  if not has_schema_privilege('service_role', 'one', 'USAGE') then
    raise exception 'service_role_one_schema_usage_missing';
  end if;
end
$preflight$;

-- Preserve the currently configured exposed schemas and add only one.
alter role authenticator
  set pgrst.db_schemas = 'public,graphql_public,storage,identity,one';

notify pgrst, 'reload config';

-- No GRANT statements are intentionally included.
