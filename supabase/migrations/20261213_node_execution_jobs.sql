-- IZAKHONO ONE: durable, node-scoped execution queue.
-- Apply only through the reviewed Supabase migration workflow.
create table if not exists one.node_jobs (
  id uuid primary key default gen_random_uuid(),
  node_id text not null references one.node_registry(node_id) on delete restrict,
  task text not null check (task in ('node.inspect','workspace.create')),
  input jsonb not null default '{}'::jsonb,
  status text not null default 'submitted'
    check (status in ('submitted','awaiting_approval','queued','running','succeeded','failed','cancelled','expired')),
  approval_required boolean not null default false,
  approved_at timestamptz,
  approved_by text,
  idempotency_key text,
  correlation_id text,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  lease_owner text,
  lease_expires_at timestamptz,
  result jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint node_jobs_idempotency_unique unique (node_id,idempotency_key)
);
create index if not exists node_jobs_claim_idx
  on one.node_jobs(node_id,status,created_at)
  where status in ('queued','running');
create index if not exists node_jobs_created_idx on one.node_jobs(created_at desc);

create table if not exists one.node_job_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references one.node_jobs(id) on delete restrict,
  node_id text not null references one.node_registry(node_id) on delete restrict,
  event_type text not null,
  correlation_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists node_job_events_job_idx
  on one.node_job_events(job_id,created_at);

alter table one.node_jobs enable row level security;
alter table one.node_job_events enable row level security;
revoke all on one.node_jobs from anon, authenticated;
revoke all on one.node_job_events from anon, authenticated;
grant select,insert,update,delete on one.node_jobs to service_role;
grant select,insert on one.node_job_events to service_role;

create or replace function one.claim_node_job(p_node_id text, p_lease_owner text default 'node-agent', p_lease_seconds integer default 60)
returns setof one.node_jobs
language plpgsql
security definer
set search_path = pg_catalog, one
as $$
declare
  claimed_id uuid;
  claimed_row one.node_jobs%rowtype;
begin
  if p_node_id is null or length(trim(p_node_id)) = 0
     or p_lease_owner is null or length(trim(p_lease_owner)) = 0 then
    raise exception 'invalid_claim_arguments' using errcode = '22023';
  end if;
  if p_lease_seconds < 15 or p_lease_seconds > 300 then
    raise exception 'invalid_lease_duration' using errcode = '22023';
  end if;

  update one.node_jobs
  set status = 'expired', finished_at = now(), updated_at = now(), error_code = 'lease_attempts_exhausted'
  where node_id = p_node_id and status = 'running'
    and lease_expires_at < now() and attempts >= max_attempts;

  select id into claimed_id
  from one.node_jobs
  where node_id = p_node_id
    and exists (select 1 from one.node_registry n where n.node_id = p_node_id and n.state = 'ready' and n.health = 'healthy' and n.security_posture = 'ready' and n.last_seen_at >= now() - interval '90 seconds')
    and (
      status = 'queued'
      or (status = 'running' and lease_expires_at < now() and attempts < max_attempts)
    )
  order by created_at asc
  limit 1
  for update skip locked;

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

  insert into one.node_job_events(job_id,node_id,event_type,correlation_id,payload)
  values (claimed_row.id,claimed_row.node_id,'job.leased',claimed_row.correlation_id,
    jsonb_build_object('attempt',claimed_row.attempts,'lease_owner',p_lease_owner));

  return next claimed_row;
end;
$$;

revoke all on function one.claim_node_job(text,text,integer) from public, anon, authenticated;
grant execute on function one.claim_node_job(text,text,integer) to service_role;


-- Complete only while the caller still owns an unexpired lease.
create or replace function one.finish_node_job(
  p_job_id uuid,
  p_node_id text,
  p_lease_owner text,
  p_status text,
  p_result jsonb default null,
  p_error_code text default null
)
returns setof one.node_jobs
language plpgsql
security definer
set search_path = pg_catalog, one
as $$
declare
  finished_row one.node_jobs%rowtype;
begin
  if p_status not in ('succeeded','failed') then
    raise exception 'invalid_job_outcome' using errcode = '22023';
  end if;

  update one.node_jobs
  set status = p_status,
      result = p_result,
      error_code = nullif(left(trim(coalesce(p_error_code, '')), 80), ''),
      finished_at = now(),
      updated_at = now(),
      lease_expires_at = null
  where id = p_job_id
    and node_id = p_node_id
    and lease_owner = p_lease_owner
    and status = 'running'
    and lease_expires_at > now()
  returning * into finished_row;

  if not found then
    return;
  end if;

  insert into one.node_job_events(job_id,node_id,event_type,correlation_id,payload)
  values (finished_row.id,finished_row.node_id,
    case when p_status='succeeded' then 'job.succeeded' else 'job.failed' end,
    finished_row.correlation_id,
    jsonb_build_object('attempts',finished_row.attempts,'error_code',finished_row.error_code));

  return next finished_row;
end;
$$;

revoke all on function one.finish_node_job(uuid,text,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function one.finish_node_job(uuid,text,text,text,jsonb,text) to service_role;
