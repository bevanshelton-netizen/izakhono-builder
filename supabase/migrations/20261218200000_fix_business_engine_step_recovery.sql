-- Restore failed and stale business-engine steps before retrying their jobs.
-- Keep retries bounded so permanently failing work cannot loop forever.
create or replace function public.recover_business_engine_jobs(p_max_attempts integer default 3)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_max_attempts integer := least(greatest(coalesce(p_max_attempts, 3), 1), 10);
  v_failed_steps integer := 0;
  v_failed_jobs integer := 0;
  v_stale_steps integer := 0;
  v_stale_jobs integer := 0;
  v_completed_stale_jobs integer := 0;
  v_exhausted_steps integer := 0;
  v_exhausted_jobs integer := 0;
begin
  -- Re-queue failed steps only when the parent job still has retry budget.
  update public.business_engine_job_steps s
     set status = 'queued',
         started_at = null,
         completed_at = null,
         error = null
    from public.business_engine_jobs j
   where j.id = s.job_id
     and j.status = 'failed'
     and coalesce(j.attempts, 0) < v_max_attempts
     and s.status = 'failed';
  get diagnostics v_failed_steps = row_count;

  update public.business_engine_jobs j
     set status = 'queued',
         completed_at = null,
         updated_at = now(),
         last_error = null
   where j.status = 'failed'
     and coalesce(j.attempts, 0) < v_max_attempts
     and exists (
       select 1 from public.business_engine_job_steps s
        where s.job_id = j.id and s.status = 'queued'
     );
  get diagnostics v_failed_jobs = row_count;

  -- Recover interrupted running and failed steps on stale jobs.
  update public.business_engine_job_steps s
     set status = 'queued',
         started_at = null,
         completed_at = null,
         error = null
    from public.business_engine_jobs j
   where j.id = s.job_id
     and j.status = 'running'
     and j.updated_at < now() - interval '15 minutes'
     and coalesce(j.attempts, 0) < v_max_attempts
     and s.status in ('running', 'failed');
  get diagnostics v_stale_steps = row_count;

  update public.business_engine_jobs j
     set status = 'queued',
         updated_at = now(),
         last_error = coalesce(j.last_error, 'Recovered stale execution')
   where j.status = 'running'
     and j.updated_at < now() - interval '15 minutes'
     and coalesce(j.attempts, 0) < v_max_attempts
     and exists (
       select 1 from public.business_engine_job_steps s
        where s.job_id = j.id and s.status = 'queued'
     );
  get diagnostics v_stale_jobs = row_count;

  -- If every step already completed before the worker stopped, close the job.
  update public.business_engine_jobs j
     set status = 'completed',
         completed_at = coalesce(j.completed_at, now()),
         updated_at = now()
   where j.status = 'running'
     and j.updated_at < now() - interval '15 minutes'
     and coalesce(j.attempts, 0) < v_max_attempts
     and exists (
       select 1 from public.business_engine_job_steps s
        where s.job_id = j.id
     )
     and not exists (
       select 1 from public.business_engine_job_steps s
        where s.job_id = j.id and s.status in ('queued', 'running', 'failed')
     );
  get diagnostics v_completed_stale_jobs = row_count;

  -- Exhausted stale jobs are terminal failures, including any unstarted steps.
  update public.business_engine_job_steps s
     set status = 'failed',
         completed_at = coalesce(s.completed_at, now()),
         error = coalesce(s.error, 'Retry limit reached after stale execution')
    from public.business_engine_jobs j
   where j.id = s.job_id
     and j.status = 'running'
     and j.updated_at < now() - interval '15 minutes'
     and coalesce(j.attempts, 0) >= v_max_attempts
     and s.status in ('queued', 'running');
  get diagnostics v_exhausted_steps = row_count;

  update public.business_engine_jobs j
     set status = 'failed',
         completed_at = now(),
         updated_at = now(),
         last_error = coalesce(j.last_error, 'Retry limit reached after stale execution')
   where j.status = 'running'
     and j.updated_at < now() - interval '15 minutes'
     and coalesce(j.attempts, 0) >= v_max_attempts;
  get diagnostics v_exhausted_jobs = row_count;

  return jsonb_build_object(
    'ok', true,
    'max_attempts', v_max_attempts,
    'requeued_failed_steps', v_failed_steps,
    'requeued_failed_jobs', v_failed_jobs,
    'requeued_stale_steps', v_stale_steps,
    'requeued_stale_jobs', v_stale_jobs,
    'completed_stale_jobs', v_completed_stale_jobs,
    'failed_exhausted_steps', v_exhausted_steps,
    'failed_exhausted_jobs', v_exhausted_jobs,
    'checked_at', now()
  );
end;
$function$;
