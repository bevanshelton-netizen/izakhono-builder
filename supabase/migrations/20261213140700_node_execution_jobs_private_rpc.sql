-- Private-schema NODE01 queue bridge.
-- Keep schema one private: all PostgREST access goes through this service-role-only RPC.
create or replace function public.iz_one_node_jobs_control(
  p_action text,
  p_node_id text default null,
  p_job_id uuid default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_result jsonb := '[]'::jsonb;
  v_status text;
  v_lease_owner text;
begin
  if current_user <> 'service_role' then
    raise insufficient_privilege using message = 'service_role_required';
  end if;

  case p_action
    when 'node_list_all' then
      select coalesce(jsonb_agg(to_jsonb(n) order by n.node_id), '[]'::jsonb)
        into v_result from one.node_registry as n;

    when 'job_event_insert' then
      insert into one.node_job_events(job_id,node_id,event_type,correlation_id,payload)
      values (
        (p_payload->>'job_id')::uuid,
        p_payload->>'node_id',
        p_payload->>'event_type',
        nullif(p_payload->>'correlation_id',''),
        coalesce(p_payload->'payload','{}'::jsonb)
      );
      v_result := '[]'::jsonb;

    when 'job_list' then
      select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc), '[]'::jsonb)
        into v_result
        from (
          select j.* from one.node_jobs as j
          where p_node_id is null or j.node_id = p_node_id
          order by j.created_at desc limit 100
        ) as q;

    when 'job_get' then
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        into v_result from one.node_jobs as j where j.id = p_job_id
         and (p_payload->>'status_filter' is null
           or p_payload->>'status_filter' = 'eq.' || j.status
           or (p_payload->>'status_filter' like 'in.(%' and j.status = any(string_to_array(replace(replace(p_payload->>'status_filter','in.(',''),')',''),','))));

    when 'job_find_idempotency' then
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        into v_result from one.node_jobs as j
       where j.node_id = p_node_id and j.idempotency_key = p_payload->>'idempotency_key';

    when 'job_create' then
      insert into one.node_jobs as j (
        node_id,task,input,status,approval_required,idempotency_key,
        correlation_id,max_attempts
      ) values (
        p_payload->>'node_id',
        p_payload->>'task',
        coalesce(p_payload->'input','{}'::jsonb),
        'submitted',
        coalesce((p_payload->>'approval_required')::boolean,false),
        nullif(p_payload->>'idempotency_key',''),
        nullif(p_payload->>'correlation_id',''),
        coalesce((p_payload->>'max_attempts')::integer,3)
      )
      on conflict (node_id,idempotency_key) do nothing
      returning to_jsonb(j) into v_result;
      if v_result is null then v_result := '[]'::jsonb; else v_result := jsonb_build_array(v_result); end if;

    when 'job_activate' then
      v_status := p_payload->>'status';
      if v_status not in ('queued','awaiting_approval') then
        raise invalid_parameter_value using message = 'invalid_job_activation_status';
      end if;
      update one.node_jobs as j
         set status = v_status, updated_at = coalesce(nullif(p_payload->>'updated_at','')::timestamptz,now())
       where j.id = p_job_id and j.status = 'submitted'
      returning to_jsonb(j) into v_result;
      if v_result is null then v_result := '[]'::jsonb; else v_result := jsonb_build_array(v_result); end if;

    when 'job_approve' then
      update one.node_jobs as j
         set status = 'queued',
             approved_at = coalesce(nullif(p_payload->>'approved_at','')::timestamptz,now()),
             approved_by = nullif(p_payload->>'approved_by',''),
             updated_at = coalesce(nullif(p_payload->>'updated_at','')::timestamptz,now())
       where j.id = p_job_id and j.status = 'awaiting_approval'
      returning to_jsonb(j) into v_result;
      if v_result is null then v_result := '[]'::jsonb; else v_result := jsonb_build_array(v_result); end if;

    when 'job_cancel' then
      update one.node_jobs as j
         set status = 'cancelled',
             finished_at = coalesce(nullif(p_payload->>'finished_at','')::timestamptz,now()),
             updated_at = coalesce(nullif(p_payload->>'updated_at','')::timestamptz,now())
       where j.id = p_job_id and j.status in ('submitted','awaiting_approval','queued')
      returning to_jsonb(j) into v_result;
      if v_result is null then v_result := '[]'::jsonb; else v_result := jsonb_build_array(v_result); end if;

    when 'job_claim' then
      v_lease_owner := p_payload->>'lease_owner';
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        into v_result
        from one.claim_node_job(p_node_id,v_lease_owner,coalesce((p_payload->>'lease_seconds')::integer,60)) as j;

    when 'job_finish' then
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        into v_result
        from one.finish_node_job(
          p_job_id,p_node_id,p_payload->>'lease_owner',p_payload->>'status',
          p_payload->'result',p_payload->>'error_code'
        ) as j;

    when 'agent_credential_rotate' then
      insert into one.node_agent_credentials as c(node_id,token_hash,active,revoked_at)
      values (p_node_id,p_payload->>'token_hash',true,null)
      on conflict (node_id) do update
        set token_hash=excluded.token_hash,active=true,revoked_at=null
      returning jsonb_build_object('node_id',c.node_id,'active',c.active) into v_result;
      if v_result is null then v_result := '[]'::jsonb; else v_result := jsonb_build_array(v_result); end if;

    when 'agent_credential_revoke' then
      update one.node_agent_credentials as c
         set active=false,revoked_at=coalesce(nullif(p_payload->>'revoked_at','')::timestamptz,now())
       where c.node_id=p_node_id and c.active is true
      returning jsonb_build_object('node_id',c.node_id,'active',c.active) into v_result;
      if v_result is null then v_result := '[]'::jsonb; else v_result := jsonb_build_array(v_result); end if;

    else
      raise invalid_parameter_value using message = 'unsupported_node_jobs_action';
  end case;

  return coalesce(v_result,'[]'::jsonb);
end;
$function$;

revoke all on function public.iz_one_node_jobs_control(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.iz_one_node_jobs_control(text,text,uuid,jsonb) to service_role;
