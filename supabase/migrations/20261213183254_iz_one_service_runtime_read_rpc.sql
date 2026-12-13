CREATE OR REPLACE FUNCTION public.iz_one_service_runtime_read()
RETURNS TABLE (
  service_slug text,
  state text,
  health text,
  version text,
  last_check_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT r.service_slug, r.state, r.health, r.version, r.last_check_at
  FROM one.service_runtime_state AS r
  ORDER BY r.service_slug ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.iz_one_service_runtime_read() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.iz_one_service_runtime_read() TO service_role;
