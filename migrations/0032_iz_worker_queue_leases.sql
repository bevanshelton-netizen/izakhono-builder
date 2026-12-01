-- Durable, lease-based queue operations for the IZAKHONO autonomous project factory.
-- Additive only: reuses the existing IZAKHONO worker registry, jobs and event ledger.

alter table public.iz_worker_jobs
  add column if not exists lease_token uuid,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists heartbeat_at timestamptz;

create index if not exists iz_worker_jobs_autonomy_claim_idx
  on public.iz_worker_jobs (worker_key, job_type, status, priority desc, not_before, created_at);

create index if not exists iz_worker_jobs_autonomy_lease_idx
  on public.iz_worker_jobs (lease_expires_at)
  where status = 'running';

create or replace function public.iz_enqueue_autonomy_worker_job(
  p_job_key text,
  p_worker_key text,
  p_priority integer default 100,
  p_payload jsonb default '{}'::jsonb,
  p_max_attempts integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_job public.iz_worker_jobs%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if nullif(trim(p_job_key), '') is null then raise exception 'job_key_required'; end if;
  if not exists (
    select 1 from public.iz_worker_registry
    where worker_key = p_worker_key and active = true and status in ('ready','busy')
  ) then raise exception 'worker_not_active'; end if;

  insert into public.iz_worker_jobs (
    job_key, platform_slug, campaign_key, worker_key, job_type, priority,
    status, payload, max_attempts, not_before
  ) values (
    p_job_key, 'izakhono-autonomous-project-factory', 'autonomy',
    p_worker_key, 'autonomy-agent-worker-tick',
    greatest(1, least(coalesce(p_priority, 100), 100)),
    'queued', coalesce(p_payload, '{}'::jsonb),
    greatest(1, least(coalesce(p_max_attempts, 5), 10)), now()
  )
  on conflict (job_key) do nothing;

  select * into v_job from public.iz_worker_jobs where job_key = p_job_key;
  if not found then raise exception 'autonomy_job_enqueue_failed'; end if;
  return jsonb_build_object(
    'job_id', v_job.id,
    'job_key', v_job.job_key,
    'status', v_job.status,
    'attempts', v_job.attempts,
    'result', v_job.result,
    'lease_expires_at', v_job.lease_expires_at
  );
end;
$function$;

create or replace function public.iz_claim_autonomy_worker_job(
  p_worker_key text default 'command',
  p_lease_seconds integer default 600
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_job public.iz_worker_jobs%rowtype;
  v_token uuid := gen_random_uuid();
  v_lease_seconds integer := greatest(60, least(coalesce(p_lease_seconds, 600), 1800));
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  update public.iz_worker_jobs
     set status = 'failed',
         completed_at = now(),
         lease_token = null,
         lease_expires_at = null,
         error_message = coalesce(error_message, 'worker lease expired; retry limit reached'),
         updated_at = now()
   where worker_key = p_worker_key
     and job_type = 'autonomy-agent-worker-tick'
     and status = 'running'
     and (lease_expires_at is null or lease_expires_at <= now())
     and attempts >= max_attempts;

  select * into v_job
    from public.iz_worker_jobs
   where worker_key = p_worker_key
     and job_type = 'autonomy-agent-worker-tick'
     and not_before <= now()
     and attempts < max_attempts
     and (
       status = 'queued'
       or (status = 'running' and (lease_expires_at is null or lease_expires_at <= now()))
     )
   order by priority desc, created_at asc
   for update skip locked
   limit 1;

  if not found then return null; end if;

  update public.iz_worker_jobs
     set status = 'running',
         attempts = attempts + 1,
         claimed_at = now(),
         heartbeat_at = now(),
         lease_token = v_token,
         lease_expires_at = now() + make_interval(secs => v_lease_seconds),
         updated_at = now()
   where id = v_job.id
   returning * into v_job;

  insert into public.iz_worker_events(job_id, worker_key, event_type, detail)
  values (
    v_job.id, p_worker_key,
    case when v_job.attempts > 1 then 'lease_reclaimed' else 'claimed' end,
    jsonb_build_object('attempt', v_job.attempts, 'lease_expires_at', v_job.lease_expires_at)
  );

  return jsonb_build_object(
    'job_id', v_job.id,
    'job_key', v_job.job_key,
    'worker_key', v_job.worker_key,
    'attempts', v_job.attempts,
    'lease_token', v_job.lease_token,
    'lease_expires_at', v_job.lease_expires_at,
    'payload', v_job.payload
  );
end;
$function$;

create or replace function public.iz_complete_autonomy_worker_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_result jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare v_job public.iz_worker_jobs%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  update public.iz_worker_jobs
     set status = 'completed',
         result = coalesce(p_result, '{}'::jsonb),
         completed_at = now(),
         lease_token = null,
         lease_expires_at = null,
         heartbeat_at = now(),
         error_message = null,
         updated_at = now()
   where id = p_job_id and status = 'running' and lease_token = p_lease_token
     and lease_expires_at > now()
   returning * into v_job;
  if not found then raise exception 'worker_lease_lost' using errcode = '40001'; end if;

  insert into public.iz_worker_events(job_id, worker_key, event_type, detail)
  values (v_job.id, v_job.worker_key, 'completed',
          jsonb_build_object('attempts', v_job.attempts, 'result_status', v_job.result->>'status'));
  return jsonb_build_object('job_id', v_job.id, 'status', v_job.status);
end;
$function$;

create or replace function public.iz_fail_autonomy_worker_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_error text,
  p_retry_delay_seconds integer default 60
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_job public.iz_worker_jobs%rowtype;
  v_next_status text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  select * into v_job from public.iz_worker_jobs
   where id = p_job_id and status = 'running' and lease_token = p_lease_token
     and lease_expires_at > now()
   for update;
  if not found then raise exception 'worker_lease_lost' using errcode = '40001'; end if;

  v_next_status := case when v_job.attempts < v_job.max_attempts then 'queued' else 'failed' end;
  update public.iz_worker_jobs
     set status = v_next_status,
         not_before = case when v_next_status = 'queued'
           then now() + make_interval(secs => greatest(15, least(coalesce(p_retry_delay_seconds, 60), 3600)))
           else not_before end,
         completed_at = case when v_next_status = 'failed' then now() else null end,
         error_message = left(coalesce(p_error, 'worker-execution-failed'), 2000),
         lease_token = null,
         lease_expires_at = null,
         updated_at = now()
   where id = p_job_id
   returning * into v_job;

  insert into public.iz_worker_events(job_id, worker_key, event_type, detail)
  values (v_job.id, v_job.worker_key, 'failed',
          jsonb_build_object('status', v_job.status, 'attempts', v_job.attempts, 'error', v_job.error_message));
  return jsonb_build_object('job_id', v_job.id, 'status', v_job.status, 'attempts', v_job.attempts);
end;
$function$;


create or replace function public.iz_heartbeat_autonomy_worker_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_lease_seconds integer default 900
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare v_job public.iz_worker_jobs%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  update public.iz_worker_jobs
     set heartbeat_at = now(),
         lease_expires_at = now() + make_interval(secs => greatest(60, least(coalesce(p_lease_seconds, 900), 1800))),
         updated_at = now()
   where id = p_job_id and status = 'running' and lease_token = p_lease_token
     and lease_expires_at > now()
   returning * into v_job;
  if not found then raise exception 'worker_lease_lost' using errcode = '40001'; end if;
  return jsonb_build_object('job_id', v_job.id, 'lease_expires_at', v_job.lease_expires_at);
end;
$function$;

revoke all on function public.iz_enqueue_autonomy_worker_job(text,text,integer,jsonb,integer) from public, anon, authenticated;
revoke all on function public.iz_claim_autonomy_worker_job(text,integer) from public, anon, authenticated;
revoke all on function public.iz_complete_autonomy_worker_job(uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.iz_heartbeat_autonomy_worker_job(uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.iz_fail_autonomy_worker_job(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.iz_enqueue_autonomy_worker_job(text,text,integer,jsonb,integer) to service_role;
grant execute on function public.iz_claim_autonomy_worker_job(text,integer) to service_role;
grant execute on function public.iz_complete_autonomy_worker_job(uuid,uuid,jsonb) to service_role;
grant execute on function public.iz_heartbeat_autonomy_worker_job(uuid,uuid,integer) to service_role;
grant execute on function public.iz_fail_autonomy_worker_job(uuid,uuid,text,integer) to service_role;
