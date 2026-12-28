-- Repair the general Provisioner worker contract.
-- The worker must never report external work as successful without a real adapter executor.
-- Keep all execution functions service_role-only (existing grants are unchanged).

create or replace function public.provisioner_complete_step(
  p_step_id uuid,
  p_status text,
  p_output jsonb default '{}'::jsonb,
  p_error_code text default null,
  p_error_message text default null
)
returns boolean
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_job_id uuid;
  v_total integer;
  v_done integer;
  v_failed integer;
  v_blocked integer;
  v_next text;
  v_new_job_status text;
begin
  if p_status not in ('passed','failed','blocked','skipped') then
    raise exception 'invalid_step_status';
  end if;

  update public.provisioner_steps
     set status = p_status,
         output = coalesce(p_output, '{}'::jsonb),
         error_code = p_error_code,
         error_message = p_error_message,
         completed_at = now(),
         updated_at = now()
   where id = p_step_id
     and status = 'running'
  returning job_id into v_job_id;

  if v_job_id is null then
    return false;
  end if;

  insert into public.provisioner_events(job_id, step_id, event_type, payload)
  values (v_job_id, p_step_id, 'STEP_COMPLETED',
          jsonb_build_object('status', p_status, 'error_code', p_error_code));

  select count(*),
         count(*) filter (where status in ('passed','skipped')),
         count(*) filter (where status = 'failed'),
         count(*) filter (where status = 'blocked')
    into v_total, v_done, v_failed, v_blocked
    from public.provisioner_steps
   where job_id = v_job_id;

  select s.step_key into v_next
    from public.provisioner_steps s
   where s.job_id = v_job_id
     and s.status = 'queued'
     and not exists (
       select 1 from public.provisioner_steps d
        where d.job_id = s.job_id
          and d.step_key = any(s.depends_on)
          and d.status not in ('passed','skipped')
     )
   order by s.created_at
   limit 1;

  v_new_job_status := case
    when v_failed > 0 then 'failed'
    when v_blocked > 0 then 'blocked'
    when v_done = v_total then 'ready'
    else 'queued'
  end;

  update public.provisioner_jobs
     set status = v_new_job_status,
         current_step = coalesce(v_next, 'VERIFY'),
         progress = case when v_total = 0 then 0 else round(100.0 * v_done / v_total)::integer end,
         error_code = case when v_failed > 0 or v_blocked > 0 then p_error_code else null end,
         error_message = case when v_failed > 0 or v_blocked > 0 then p_error_message else null end,
         completed_at = case when v_new_job_status in ('failed','blocked','ready') then now() else null end,
         updated_at = now()
   where id = v_job_id;

  return true;
end;
$function$;

create or replace function public.provisioner_run_once(p_max_steps integer default 8)
returns jsonb
language plpgsql
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_job jsonb;
  v_step jsonb;
  v_job_id uuid;
  v_step_id uuid;
  v_service_type text;
  v_step_key text;
  v_results jsonb := '[]'::jsonb;
  v_count integer := 0;
begin
  v_job := public.provisioner_claim_next_job();
  if coalesce(v_job->>'job_id', '') = '' then
    return jsonb_build_object('ok', true, 'status', 'idle', 'results', v_results);
  end if;

  v_job_id := (v_job->>'job_id')::uuid;

  while v_count < greatest(1, least(coalesce(p_max_steps, 8), 12)) loop
    v_step := public.provisioner_claim_next_step(v_job_id);
    exit when coalesce(v_step->>'step_id', '') = '';

    v_step_id := (v_step->>'step_id')::uuid;
    v_service_type := coalesce(v_step->>'service_type', 'control');
    v_step_key := coalesce(v_step->>'step_key', '');

    if v_service_type = 'control' then
      perform public.provisioner_complete_step(
        v_step_id, 'passed',
        jsonb_build_object('executor', 'provisioner_run_once', 'mode', 'internal', 'step_key', v_step_key),
        null, null
      );
      v_results := v_results || jsonb_build_array(
        jsonb_build_object('step_id', v_step_id, 'step_key', v_step_key, 'status', 'passed', 'executor', 'internal')
      );
      v_count := v_count + 1;
    else
      -- A configured endpoint is not an executor. Stop until a real, authenticated,
      -- idempotent provider adapter returns a verifiable result.
      perform public.provisioner_complete_step(
        v_step_id, 'blocked',
        jsonb_build_object('executor', 'provisioner_run_once', 'service_type', v_service_type,
                           'safe_stop', true, 'external_side_effect_attempted', false),
        'EXECUTOR_NOT_IMPLEMENTED',
        format('No verified execution adapter is connected for %s. Safe stop: no external side effect attempted.', v_service_type)
      );
      v_results := v_results || jsonb_build_array(
        jsonb_build_object('step_id', v_step_id, 'step_key', v_step_key, 'status', 'blocked', 'service_type', v_service_type)
      );
      exit;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'status', 'processed', 'job_id', v_job_id, 'results', v_results);
end;
$function$;

revoke all on function public.provisioner_complete_step(uuid,text,jsonb,text,text) from public, anon, authenticated;
grant execute on function public.provisioner_complete_step(uuid,text,jsonb,text,text) to service_role;

revoke all on function public.provisioner_run_once(integer) from public, anon, authenticated;
grant execute on function public.provisioner_run_once(integer) to service_role;
