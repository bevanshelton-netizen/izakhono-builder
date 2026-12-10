-- FAISReady notification recovery and owner exception queue.
-- Apply after 008_faisready_learner_entitlements.sql on the owned runtime.
alter table faisready_learner_entitlements
  add column if not exists recovery_version integer not null default 0
  check (recovery_version >= 0);

create table if not exists faisready_owner_exceptions (
  id bigint generated always as identity primary key,
  entitlement_id text not null references faisready_learner_entitlements(id),
  payment_reference text not null,
  exception_type text not null,
  detail jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open','resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists faisready_owner_exception_open_unique
  on faisready_owner_exceptions(entitlement_id, exception_type) where status = 'open';
create index if not exists faisready_owner_exception_queue_idx
  on faisready_owner_exceptions(status, created_at);

create or replace function faisready_rotate_failed_activation_code(
  p_entitlement_id text,
  p_activation_code_hash char(64),
  p_activation_code_expires_at timestamptz,
  p_now timestamptz default now()
) returns setof faisready_learner_entitlements
language plpgsql
security definer
set search_path = public, pg_temp
as $faisready_recovery$
begin
  return query
    update faisready_learner_entitlements
       set activation_code_hash = p_activation_code_hash,
           activation_code_expires_at = p_activation_code_expires_at,
           activation_attempts = 0,
           recovery_version = recovery_version + 1,
           notification_status = 'pending',
           notification_sent_at = null,
           notification_provider_id = null,
           updated_at = p_now
     where id = p_entitlement_id
       and status = 'pending_activation'
       and notification_status = 'failed'
    returning *;
end;
$faisready_recovery$;

create or replace function faisready_enqueue_owner_exception(
  p_entitlement_id text,
  p_payment_reference text,
  p_exception_type text,
  p_detail jsonb default '{}'::jsonb,
  p_now timestamptz default now()
) returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $faisready_exception$
declare
  v_id bigint;
begin
  insert into faisready_owner_exceptions(
    entitlement_id, payment_reference, exception_type, detail, created_at, updated_at
  ) values (
    p_entitlement_id, p_payment_reference, p_exception_type,
    coalesce(p_detail, '{}'::jsonb), p_now, p_now
  )
  on conflict (entitlement_id, exception_type) where status = 'open'
  do update set detail = excluded.detail, updated_at = excluded.updated_at
  returning id into v_id;
  return v_id;
end;
$faisready_exception$;

create or replace function faisready_resolve_owner_exception(
  p_entitlement_id text,
  p_now timestamptz default now()
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $faisready_resolve$
declare v_count integer;
begin
  update faisready_owner_exceptions
     set status = 'resolved', resolved_at = p_now, updated_at = p_now
   where entitlement_id = p_entitlement_id and status = 'open';
  get diagnostics v_count = row_count;
  return v_count;
end;
$faisready_resolve$;

revoke all on function faisready_rotate_failed_activation_code(text,char,timestamptz,timestamptz) from public;
revoke all on function faisready_enqueue_owner_exception(text,text,text,jsonb,timestamptz) from public;
revoke all on function faisready_resolve_owner_exception(text,timestamptz) from public;

create or replace function faisready_list_open_owner_exceptions(
  p_limit integer default 50
) returns table (
  id bigint,
  entitlement_id text,
  payment_reference text,
  exception_type text,
  detail jsonb,
  created_at timestamptz
)
language sql
security definer
set search_path = public, pg_temp
as $faisready_list$
  select e.id, e.entitlement_id, e.payment_reference, e.exception_type, e.detail, e.created_at
    from faisready_owner_exceptions e
   where e.status = 'open'
   order by e.created_at asc
   limit greatest(1, least(coalesce(p_limit, 50), 200));
$faisready_list$;

revoke all on function faisready_list_open_owner_exceptions(integer) from public;
