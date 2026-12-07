-- NODE01 owner session revocation validation.
-- PROPOSAL ONLY: do not apply to the live Supabase project without explicit owner approval.
-- Returns one boolean only; never returns session rows, tokens, or user data.
-- SECURITY DEFINER is narrowly required to read auth.sessions because service_role
-- intentionally has no direct SELECT/UPDATE privilege on that table.
-- The function is in the protected one schema and executable only by service_role.

create or replace function one.validate_owner_session(
  p_session_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
      from auth.sessions as s
     where s.id = p_session_id
       and s.user_id = p_user_id
  );
$function$;

revoke all on function one.validate_owner_session(uuid, uuid)
  from public, anon, authenticated;
grant execute on function one.validate_owner_session(uuid, uuid)
  to service_role;

-- No table grants are added. service_role still cannot SELECT auth.sessions.
-- No session contents are exposed; the API receives only true/false.
