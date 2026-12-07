-- IZAKHONO ONE backend-only database RPC contract.
-- Draft proposal only. Not applied to the live Supabase project.
-- SECURITY INVOKER + service_role-only EXECUTE; no anon/authenticated grants.

create or replace function public.iz_one_node_control(
  p_action text,
  p_node_id text default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_result jsonb := '[]'::jsonb;
begin
  if current_user <> 'service_role' then
    raise insufficient_privilege using message = 'service_role_required';
  end if;

  case p_action
    when 'control_credentials' then
      select coalesce(jsonb_agg(jsonb_build_object('token_hash', c.token_hash, 'label', c.label)), '[]'::jsonb)
        into v_result
        from one.node_control_credentials as c
       where c.active is true and c.revoked_at is null;
    when 'agent_credential_get' then
      select coalesce(jsonb_agg(jsonb_build_object('token_hash', c.token_hash)), '[]'::jsonb)
        into v_result
        from (select token_hash from one.node_agent_credentials
               where node_id = p_node_id and active is true and revoked_at is null limit 1) as c;
    when 'agent_credential_insert' then
      insert into one.node_agent_credentials(node_id, token_hash, active)
      values (p_payload->>'node_id', p_payload->>'token_hash', coalesce((p_payload->>'active')::boolean, true));
      v_result := jsonb_build_object('ok', true);
    when 'event_insert' then
      -- Both records commit or roll back together in this single RPC transaction.
      insert into one.node_events(node_id, event_type, correlation_id, payload)
      values (p_payload->>'node_id', p_payload->>'event_type', p_payload->>'correlation_id', coalesce(p_payload->'payload', '{}'::jsonb));
      insert into one.audit_events(event_type, actor_user_id, service_slug, correlation_id, outcome, metadata)
      values (
        p_payload->>'event_type',
        nullif(p_payload->>'actor_user_id', '')::uuid,
        'fortress',
        nullif(p_payload->>'correlation_id', ''), 'recorded',
        jsonb_build_object(
          'component', 'node-control',
          'actor_type', coalesce(nullif(p_payload->>'actor_type', ''), 'node_agent'),
          'node_id', p_payload->>'node_id',
          'payload', coalesce(p_payload->'payload', '{}'::jsonb)
        )
      );
      v_result := jsonb_build_object('ok', true, 'audit_event_recorded', true);
    when 'audit_event_insert' then
      insert into one.audit_events(event_type, actor_user_id, service_slug, correlation_id, outcome, metadata)
      values (
        p_payload->>'event_type',
        nullif(p_payload->>'actor_user_id', '')::uuid,
        nullif(p_payload->>'service_slug', ''),
        nullif(p_payload->>'correlation_id', ''),
        coalesce(nullif(p_payload->>'outcome', ''), 'recorded'),
        coalesce(p_payload->'metadata', '{}'::jsonb)
      );
      v_result := jsonb_build_object('ok', true);
    when 'audit_status' then
      select jsonb_build_object(
        'persistent', true,
        'event_count', count(*),
        'last_event_at', max(created_at)
      ) into v_result
      from one.audit_events;
    when 'registry_get' then
      select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb)
        into v_result from one.node_registry as n where n.node_id = p_node_id;
    when 'registry_list_ready' then
      select coalesce(jsonb_agg(to_jsonb(n) order by n.node_id), '[]'::jsonb)
        into v_result from one.node_registry as n
       where n.state = 'ready' and n.health = 'healthy' and n.security_posture = 'ready';
    when 'registry_upsert' then
      insert into one.node_registry as existing (
        node_id, environment, capabilities, runtime_version, state, health,
        security_posture, last_seen_at, revision, registered_at, desired_workload, metadata
      ) values (
        p_payload->>'node_id', p_payload->>'environment',
        coalesce(p_payload->'capabilities', '[]'::jsonb), p_payload->>'runtime_version',
        p_payload->>'state', p_payload->>'health', p_payload->>'security_posture',
        nullif(p_payload->>'last_seen_at', '')::timestamptz, p_payload->>'revision',
        nullif(p_payload->>'registered_at', '')::timestamptz,
        p_payload->'desired_workload', coalesce(p_payload->'metadata', '{}'::jsonb)
      )
      on conflict (node_id) do update set
        environment = excluded.environment, capabilities = excluded.capabilities,
        runtime_version = excluded.runtime_version, state = excluded.state,
        health = excluded.health, security_posture = excluded.security_posture,
        last_seen_at = excluded.last_seen_at, revision = excluded.revision,
        registered_at = excluded.registered_at, desired_workload = excluded.desired_workload,
        metadata = excluded.metadata, updated_at = now()
      returning to_jsonb(existing.*) into v_result;
    when 'service_overview' then
      select jsonb_build_object(
        'contracts', coalesce((
          select jsonb_agg(jsonb_build_object(
            'service_slug', c.service_slug, 'api_version', c.api_version, 'enabled', c.enabled
          ) order by c.service_slug)
          from one.service_contracts as c
          where c.service_slug in ('search','connecta','ai','cloud','commerce','nav','fortress')
        ), '[]'::jsonb),
        'runtime', coalesce((
          select jsonb_agg(jsonb_build_object(
            'service_slug', r.service_slug, 'state', r.state, 'health', r.health,
            'version', r.version, 'last_check_at', r.last_check_at
          ) order by r.service_slug)
          from one.service_runtime_state as r
          where r.service_slug in ('search','connecta','ai','cloud','commerce','nav','fortress')
        ), '[]'::jsonb)
      ) into v_result;

    when 'health_probe' then
      v_result := '[]'::jsonb;
    else
      raise invalid_parameter_value using message = 'unsupported_node_control_action';
  end case;
  return coalesce(v_result, '[]'::jsonb);
end;
$function$;

revoke all on function public.iz_one_node_control(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.iz_one_node_control(text, text, jsonb) to service_role;


create or replace function public.iz_one_owner_recover(
  p_user_id uuid, p_one_account_id uuid, p_email text,
  p_expected_hash text, p_new_hash text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_account_id uuid;
  v_linked_account_id uuid;
begin
  if current_user <> 'service_role' then
    raise insufficient_privilege using message = 'service_role_required';
  end if;
  if p_user_id is null or p_one_account_id is null
     or coalesce(trim(p_email), '') = ''
     or coalesce(trim(p_expected_hash), '') = ''
     or coalesce(trim(p_new_hash), '') = ''
     or p_expected_hash = p_new_hash then
    raise invalid_parameter_value using message = 'invalid_owner_recovery_request';
  end if;

  select a.id into v_account_id from public.vf_one_accounts as a
   where a.id = p_one_account_id and a.status = 'active'
     and lower(trim(a.owner_email)) = lower(trim(p_email))
     and a.access_token_hash = p_expected_hash for update;
  if v_account_id is null then
    raise insufficient_privilege using message = 'owner_recovery_proof_invalid';
  end if;

  select l.one_account_id into v_linked_account_id
    from public.iz_core_vf_one_links as l where l.user_id = p_user_id for update;
  if v_linked_account_id is not null and v_linked_account_id <> p_one_account_id then
    raise unique_violation using message = 'supabase_user_already_linked_to_another_one_account';
  end if;

  update public.vf_one_accounts set access_token_hash = p_new_hash where id = p_one_account_id;
  update public.vf_cashforge_accounts set access_token_hash = p_new_hash where access_token_hash = p_expected_hash;
  update public.vf_marginforge_accounts set access_token_hash = p_new_hash where access_token_hash = p_expected_hash;
  update public.vf_proofforge_accounts set access_token_hash = p_new_hash where access_token_hash = p_expected_hash;

  insert into public.iz_core_vf_one_links(user_id, one_account_id)
  values (p_user_id, p_one_account_id) on conflict (user_id) do nothing;
  select l.one_account_id into v_linked_account_id
    from public.iz_core_vf_one_links as l where l.user_id = p_user_id;
  if v_linked_account_id is distinct from p_one_account_id then
    raise unique_violation using message = 'owner_link_conflict';
  end if;

  return jsonb_build_object('ok', true, 'one_account_id', p_one_account_id, 'owner_token_rotated', true);
end;
$function$;

revoke all on function public.iz_one_owner_recover(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.iz_one_owner_recover(uuid, uuid, text, text, text) to service_role;
