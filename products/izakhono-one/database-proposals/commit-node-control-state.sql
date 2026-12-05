-- PROPOSAL ONLY — do not apply until reviewed and approved.
-- Target: Supabase project configured by supabase/config.toml; schema: one.
-- This function atomically commits a node registry upsert and its append-only event.
-- SECURITY INVOKER preserves caller privileges/RLS; only service_role receives EXECUTE.

CREATE OR REPLACE FUNCTION one.commit_node_control_state(p_node jsonb, p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, one
AS $function$
DECLARE
  v_node_id text;
  v_event_node_id text;
  v_event_type text;
BEGIN
  IF p_node IS NULL OR jsonb_typeof(p_node) <> 'object'
     OR p_event IS NULL OR jsonb_typeof(p_event) <> 'object' THEN
    RAISE EXCEPTION 'node_and_event_objects_required' USING ERRCODE = '22023';
  END IF;

  v_node_id := nullif(btrim(p_node->>'node_id'), '');
  v_event_node_id := nullif(btrim(p_event->>'node_id'), '');
  v_event_type := nullif(btrim(p_event->>'event_type'), '');

  IF v_node_id IS NULL OR v_event_type IS NULL OR v_event_node_id IS DISTINCT FROM v_node_id THEN
    RAISE EXCEPTION 'node_event_identity_mismatch' USING ERRCODE = '22023';
  END IF;

  INSERT INTO one.node_registry (
    node_id, environment, capabilities, runtime_version, state, health,
    last_seen_at, revision, security_posture, registered_at,
    desired_workload, metadata, updated_at
  )
  SELECT
    x.node_id, coalesce(x.environment, 'production'), coalesce(x.capabilities, '[]'::jsonb),
    coalesce(x.runtime_version, 'unknown'), coalesce(x.state, 'discovered'),
    coalesce(x.health, 'unknown'), x.last_seen_at, x.revision,
    coalesce(x.security_posture, 'unknown'), x.registered_at,
    x.desired_workload, coalesce(x.metadata, '{}'::jsonb), now()
  FROM jsonb_to_record(p_node) AS x(
    node_id text, environment text, capabilities jsonb, runtime_version text,
    state text, health text, last_seen_at timestamptz, revision text,
    security_posture text, registered_at timestamptz, desired_workload jsonb,
    metadata jsonb
  )
  ON CONFLICT (node_id) DO UPDATE SET
    environment = excluded.environment,
    capabilities = excluded.capabilities,
    runtime_version = excluded.runtime_version,
    state = excluded.state,
    health = excluded.health,
    last_seen_at = excluded.last_seen_at,
    revision = excluded.revision,
    security_posture = excluded.security_posture,
    registered_at = excluded.registered_at,
    desired_workload = excluded.desired_workload,
    metadata = excluded.metadata,
    updated_at = now();

  INSERT INTO one.node_events (node_id, event_type, correlation_id, payload)
  VALUES (
    v_node_id,
    v_event_type,
    nullif(p_event->>'correlation_id', ''),
    coalesce(p_event->'payload', '{}'::jsonb)
  );

  RETURN jsonb_build_object('ok', true, 'node_id', v_node_id, 'event_type', v_event_type);
END;
$function$;

REVOKE ALL ON FUNCTION one.commit_node_control_state(jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION one.commit_node_control_state(jsonb, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION one.commit_node_control_state(jsonb, jsonb) TO service_role;
