-- Verify the database-owned tenant/site binding before the first external host step.
-- This is an internal control operation: it makes no provider/network call.
-- All other non-control steps remain blocked until a real adapter is implemented.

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
  v_owner_id uuid;
  v_site_id uuid;
  v_tenant_id uuid;
  v_site_owner_id uuid;
  v_tenant_owner_id uuid;
  v_site_host_status text;
  v_tenant_status text;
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

    elsif v_service_type = 'database' and v_step_key = 'tenant_prepare' then
      -- The site-insert trigger creates these records transactionally. Verify that
      -- all three records agree on the authenticated owner before proceeding.
      select j.owner_id, j.site_id, s.host_tenant_id, s.owner_id,
             s.host_provisioning_status, t.owner_id, t.status
        into v_owner_id, v_site_id, v_tenant_id, v_site_owner_id,
             v_site_host_status, v_tenant_owner_id, v_tenant_status
        from public.provisioner_jobs j
        left join public.sites s on s.id = j.site_id
        left join public.host_tenants t on t.id = s.host_tenant_id
       where j.id = v_job_id;

      if v_owner_id is not null
         and v_site_id is not null
         and v_tenant_id is not null
         and v_site_owner_id = v_owner_id
         and v_tenant_owner_id = v_owner_id
         and v_site_host_status in ('queued', 'running')
         and v_tenant_status in ('provisioning', 'active') then
        perform public.provisioner_complete_step(
          v_step_id, 'passed',
          jsonb_build_object(
            'executor', 'provisioner_run_once',
            'mode', 'internal_binding_verification',
            'owner_binding_verified', true,
            'site_id', v_site_id,
            'tenant_id', v_tenant_id,
            'external_side_effect_attempted', false
          ),
          null, null
        );
        v_results := v_results || jsonb_build_array(
          jsonb_build_object('step_id', v_step_id, 'step_key', v_step_key,
                             'status', 'passed', 'executor', 'internal_binding_verification')
        );
      else
        perform public.provisioner_complete_step(
          v_step_id, 'blocked',
          jsonb_build_object(
            'executor', 'provisioner_run_once',
            'mode', 'internal_binding_verification',
            'safe_stop', true,
            'external_side_effect_attempted', false
          ),
          'TENANT_BINDING_VERIFICATION_FAILED',
          'Owner, WebStart site, and host tenant linkage could not be independently verified.'
        );
        v_results := v_results || jsonb_build_array(
          jsonb_build_object('step_id', v_step_id, 'step_key', v_step_key,
                             'status', 'blocked', 'error_code', 'TENANT_BINDING_VERIFICATION_FAILED')
        );
      end if;

      -- End this invocation after the database-only check. The next step is an
      -- external website-generation operation and must be handled by a verified adapter.
      exit;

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
        jsonb_build_object('step_id', v_step_id, 'step_key', v_step_key,
                           'status', 'blocked', 'service_type', v_service_type)
      );
      exit;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'status', 'processed', 'job_id', v_job_id, 'results', v_results);
end;
$function$;

revoke all on function public.provisioner_run_once(integer) from public, anon, authenticated;
grant execute on function public.provisioner_run_once(integer) to service_role;
