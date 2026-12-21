-- Keep the NODE01 claim boundary reproducible in source control.
-- Approval-required jobs need an explicit approver and timestamp.
-- A node may only claim tasks present in its registered capability list.

create or replace function one.claim_node_job(
  p_node_id text,
  p_lease_owner text default 'node-agent',
  p_lease_seconds integer default 60
)
returns setof one.node_jobs
language plpgsql
set search_path to 'pg_catalog', 'one'
as $function$
declare
  claimed_id uuid;
  claimed_row one.node_jobs%rowtype;
begin
  if p_node_id is null or length(trim(p_node_id)) = 0
     or p_lease_owner is null or length(trim(p_lease_owner)) = 0
     or p_lease_seconds is null then
    raise exception 'invalid_claim_arguments' using errcode = '22023';
  end if;

  if p_lease_seconds < 15 or p_lease_seconds > 300 then
    raise exception 'invalid_lease_duration' using errcode = '22023';
  end if;

  update one.node_jobs
  set status = 'expired',
      finished_at = now(),
      updated_at = now(),
      error_code = 'lease_attempts_exhausted'
  where node_id = p_node_id
    and status = 'running'
    and lease_expires_at < now()
    and attempts >= max_attempts;

  select j.id into claimed_id
  from one.node_jobs j
  join one.node_registry n on n.node_id = j.node_id
  where j.node_id = p_node_id
    and n.state = 'ready'
    and n.health = 'healthy'
    and n.security_posture = 'ready'
    and n.last_seen_at >= now() - interval '90 seconds'
    and j.task = any (
      select jsonb_array_elements_text(coalesce(n.capabilities, '[]'::jsonb))
    )
    and (
      not j.approval_required
      or (
        j.approved_at is not null
        and nullif(trim(j.approved_by), '') is not null
      )
    )
    and (
      j.status = 'queued'
      or (
        j.status = 'running'
        and j.lease_expires_at < now()
        and j.attempts < j.max_attempts
      )
    )
  order by j.created_at asc
  limit 1
  for update of j skip locked;

  if claimed_id is null then
    return;
  end if;

  update one.node_jobs
  set status = 'running',
      attempts = attempts + 1,
      lease_owner = p_lease_owner,
      lease_expires_at = now() + make_interval(secs => p_lease_seconds),
      started_at = coalesce(started_at, now()),
      updated_at = now()
  where id = claimed_id
  returning * into strict claimed_row;

  insert into one.node_job_events(
    job_id, node_id, event_type, correlation_id, payload
  )
  values (
    claimed_row.id,
    claimed_row.node_id,
    'job.leased',
    claimed_row.correlation_id,
    jsonb_build_object(
      'attempt', claimed_row.attempts,
      'lease_owner', p_lease_owner
    )
  );

  return next claimed_row;
end;
$function$;

-- Preserve the existing least-privilege execution boundary.
revoke all on function one.claim_node_job(text, text, integer) from public, anon, authenticated;
grant execute on function one.claim_node_job(text, text, integer) to service_role;
