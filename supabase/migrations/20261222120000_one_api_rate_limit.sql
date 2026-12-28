-- Persistent, per-principal action rate limiting for IZAKHONO ONE API.
-- Uses the existing server-only public.vf_api_rate table.
-- The caller supplies a server-keyed SHA-256 bucket key; raw user IDs, emails or owner tokens are never stored.

CREATE INDEX IF NOT EXISTS vf_api_rate_action_created_idx
  ON public.vf_api_rate(action, created_at);

-- Keep the shared rate-bucket table server-only even where project default grants are broad.
REVOKE ALL ON TABLE public.vf_api_rate FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.vf_consume_api_rate_limit(
  p_ip_hash text,
  p_action text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_count bigint;
BEGIN
  IF p_ip_hash IS NULL OR length(p_ip_hash) <> 64
     OR p_action IS NULL OR p_action !~ '^[a-z][a-z0-9_]{0,39}$'
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 10000
     OR p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'invalid_rate_limit_parameters'
      USING ERRCODE = '22023';
  END IF;

  -- Serialize a bucket/action pair so concurrent requests cannot all pass a count-then-insert race.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_ip_hash || ':' || p_action, 0));

  SELECT count(*)
    INTO v_count
    FROM public.vf_api_rate
   WHERE ip_hash = p_ip_hash
     AND action = p_action
     AND created_at >= v_now - make_interval(secs => p_window_seconds);

  IF v_count >= p_limit THEN
    RETURN false;
  END IF;

  INSERT INTO public.vf_api_rate(ip_hash, action, created_at)
  VALUES (p_ip_hash, p_action, v_now);

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.vf_consume_api_rate_limit(text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vf_consume_api_rate_limit(text, text, integer, integer)
  TO service_role;

-- Cleanup is deliberately separate from the hot request path. Schedule this
-- function through the approved IZAKHONO maintenance scheduler after release.
CREATE OR REPLACE FUNCTION public.vf_prune_api_rate_limits()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $prune$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.vf_api_rate
   WHERE action IN ('one_owner_session', 'one_owner_api', 'one_setup', 'one_adopt')
     AND created_at < clock_timestamp() - interval '1 day';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$prune$;

REVOKE ALL ON FUNCTION public.vf_prune_api_rate_limits()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vf_prune_api_rate_limits()
  TO service_role;
