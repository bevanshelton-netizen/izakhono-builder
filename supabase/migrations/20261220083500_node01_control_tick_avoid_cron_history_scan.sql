-- Keep NODE01's minute control tick bounded.
-- Do not sort/join the unindexed pg_cron.job_run_details history table here.
-- Scheduler execution history remains available to a separate diagnostic query.

create or replace function public.node01_control_tick()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_active_scheduler boolean := false;
  v_active_business_worker boolean := false;
  v_runtime_worker_healthy boolean := false;
  v_metrics jsonb;
  v_health text;
begin
  select exists(
    select 1 from cron.job
    where active and command ilike '%izakhono_scheduler_worker_tick%'
  ) into v_active_scheduler;

  select exists(
    select 1 from cron.job
    where active and command ilike '%business_engine_worker_tick%'
  ) into v_active_business_worker;

  select exists(
    select 1 from one.node_registry
    where node_id='NODE01'
      and state='ready'
      and health='healthy'
      and security_posture='ready'
      and last_seen_at >= now()-interval '90 seconds'
  ) into v_runtime_worker_healthy;

  v_health := case
    when v_active_scheduler and v_active_business_worker and v_runtime_worker_healthy then 'healthy'
    else 'degraded'
  end;

  v_metrics := jsonb_build_object(
    'scheduler_cron_active',v_active_scheduler,
    'business_engine_cron_active',v_active_business_worker,
    'scheduler_last_run_status','not_sampled_by_control_tick',
    'business_engine_last_run_status','not_sampled_by_control_tick',
    'cron_history_lookup','disabled_to_avoid_unindexed_history_scan',
    'software_runtime_worker_attached',v_runtime_worker_healthy,
    'software_runtime_worker_status',case when v_runtime_worker_healthy then 'healthy' else 'unavailable' end,
    'job_execution_enabled',v_runtime_worker_healthy,
    'job_execution_scope','allowlisted software tasks only',
    'external_compute_worker_attached',false,
    'host_dependency','none',
    'laptop_dependency',false
  );

  update public.node01_control_state
  set last_heartbeat_at=now(),
      execution_status=case when v_runtime_worker_healthy then 'worker-attached' else 'control-plane-only' end,
      worker_status=case when v_runtime_worker_healthy then 'online' else 'not-attached' end,
      metadata=(case when jsonb_typeof(metadata)='object' then metadata else '{}'::jsonb end)
        || jsonb_build_object(
          'control_plane_worker','supabase-postgres-pg_cron',
          'control_plane_worker_status',v_health,
          'software_runtime_worker_attached',v_runtime_worker_healthy,
          'software_runtime_worker_status',case when v_runtime_worker_healthy then 'healthy' else 'unavailable' end,
          'job_execution_enabled',v_runtime_worker_healthy,
          'job_execution_scope','allowlisted software tasks only',
          'external_compute_worker_attached',false,
          'host_dependency','none',
          'laptop_dependency',false,
          'last_control_tick_at',now(),
          'cron_history_lookup','disabled_to_avoid_unindexed_history_scan'
        ),
      updated_at=now()
  where id='NODE01';

  insert into public.node01_worker_heartbeats(node_id,worker_name,status,metrics)
  values('NODE01','NODE01-MANAGED-CONTROL-TICK',v_health,v_metrics);

  delete from public.node01_worker_heartbeats
  where node_id='NODE01' and observed_at < now()-interval '30 days';

  return jsonb_build_object(
    'ok',true,
    'node_id','NODE01',
    'status',v_health,
    'metrics',v_metrics,
    'heartbeat_at',now()
  );
end;
$function$;
