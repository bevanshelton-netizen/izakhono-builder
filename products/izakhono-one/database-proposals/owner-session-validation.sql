-- NODE01 owner session revocation validation.
-- PROPOSAL ONLY: do not apply to the live Supabase project without explicit owner approval.
-- Returns one boolean only; never returns session rows, tokens, or user data.
-- SECURITY DEFINER is narrowly required to read auth.sessions because service_role
-- intentionally has no direct SELECT/UPDATE privilege on that table.
-- The function is in the protected one schema and executable only by service_role.
-- The migration role must own the function and have read access to auth.sessions.

DO $$
BEGIN
  IF NOT has_schema_privilege(current_user, 'auth', 'USAGE')
     OR NOT has_table_privilege(current_user, 'auth.sessions', 'SELECT') THEN
    RAISE EXCEPTION 'migration_role_must_have_auth_sessions_select_for_session_check';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION one.validate_owner_session(
  p_session_id uuid,
  p_user_id uuid,
  p_idle_timeout_seconds integer DEFAULT 0
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM auth.sessions AS s
     WHERE s.id = p_session_id
       AND s.user_id = p_user_id
       AND (s.not_after IS NULL OR s.not_after > now())
       AND (
         coalesce(p_idle_timeout_seconds, 0) <= 0
         OR coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.created_at)
              + make_interval(secs => p_idle_timeout_seconds) > now()
       )
  )
$$;

REVOKE ALL ON FUNCTION one.validate_owner_session(uuid, uuid, integer)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.validate_owner_session(uuid, uuid, integer)
  TO service_role;

-- No table grants are added. service_role still cannot SELECT auth.sessions.
-- No session contents are exposed; the API receives only true/false.
