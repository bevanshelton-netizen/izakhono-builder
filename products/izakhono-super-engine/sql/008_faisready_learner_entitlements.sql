-- FAISReady learner entitlement storage for the IZAKHONO-owned PostgreSQL runtime.
-- Apply only after reviewing the target database and confirming a backup.
-- This migration is intentionally portable PostgreSQL (no Supabase-specific RLS).

create table if not exists faisready_learner_entitlements (
  id text primary key,
  payment_reference text not null unique
    references iz_payment_intents(external_transaction_id),
  customer_email text not null,
  course_id text not null check (course_id in ('RE5')),
  course_name text not null,
  activation_code_hash char(64) not null,
  activation_code_expires_at timestamptz not null,
  activation_attempts integer not null default 0 check (activation_attempts between 0 and 5),
  notification_status text not null default 'pending'
    check (notification_status in ('pending','sent','failed')),
  notification_sent_at timestamptz,
  notification_provider_id text,
  status text not null default 'pending_activation'
    check (status in ('pending_activation','active','revoked')),
  activated_at timestamptz,
  revoked_at timestamptz,
  revocation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status <> 'active') or activated_at is not null),
  check ((status <> 'revoked') or revoked_at is not null)
);

create index if not exists faisready_entitlements_email_status_idx
  on faisready_learner_entitlements (lower(customer_email), status, created_at desc);

create index if not exists faisready_entitlements_expiry_idx
  on faisready_learner_entitlements (activation_code_expires_at)
  where status = 'pending_activation';

-- One row per email and rolling window; used to rate-limit invalid activation attempts.
create table if not exists faisready_activation_rate_limits (
  email_key char(64) primary key,
  window_started_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists faisready_fulfillment_audit (
  id bigint generated always as identity primary key,
  entitlement_id text references faisready_learner_entitlements(id),
  payment_reference text not null,
  event_type text not null check (event_type in (
    'entitlement.created','notification.sent','notification.failed',
    'activation.succeeded','activation.rejected','entitlement.revoked'
  )),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists faisready_fulfillment_audit_payment_idx
  on faisready_fulfillment_audit(payment_reference, created_at);

-- Create exactly one entitlement per already-verified payment. Call only from the
-- trusted fulfilment service after payment signature, reference, amount, currency
-- and settlement evidence have been independently verified.
create or replace function faisready_create_pending_entitlement(
  p_id text,
  p_payment_reference text,
  p_customer_email text,
  p_course_id text,
  p_course_name text,
  p_activation_code_hash char(64),
  p_activation_code_expires_at timestamptz
) returns setof faisready_learner_entitlements
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_course_id <> 'RE5' then
    raise exception 'Course is not enabled for automated fulfilment';
  end if;
  if p_customer_email is null or length(trim(p_customer_email)) = 0 then
    raise exception 'Customer email is required';
  end if;
  return query
    insert into faisready_learner_entitlements (
      id, payment_reference, customer_email, course_id, course_name,
      activation_code_hash, activation_code_expires_at
    )
    values (
      p_id, p_payment_reference, lower(trim(p_customer_email)), p_course_id,
      p_course_name, p_activation_code_hash, p_activation_code_expires_at
    )
    on conflict (payment_reference) do nothing
    returning *;
end;
$$;

-- Atomic single-use activation. A per-email rolling counter limits guessing,
-- including attempts where the submitted digest does not match any entitlement.
create or replace function faisready_activate_entitlement(
  p_customer_email text,
  p_activation_code_hash char(64),
  p_email_rate_key char(64),
  p_now timestamptz default now()
) returns setof faisready_learner_entitlements
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attempts integer;
  v_entitlement faisready_learner_entitlements%rowtype;
begin
  insert into faisready_activation_rate_limits(email_key, window_started_at, attempt_count)
  values (p_email_rate_key, p_now, 1)
  on conflict (email_key) do update
    set attempt_count = case
          when faisready_activation_rate_limits.window_started_at < p_now - interval '15 minutes' then 1
          else faisready_activation_rate_limits.attempt_count + 1
        end,
        window_started_at = case
          when faisready_activation_rate_limits.window_started_at < p_now - interval '15 minutes' then p_now
          else faisready_activation_rate_limits.window_started_at
        end,
        updated_at = p_now
  returning attempt_count into v_attempts;

  if v_attempts > 5 then
    return;
  end if;

  select * into v_entitlement
    from faisready_learner_entitlements
   where lower(customer_email) = lower(trim(p_customer_email))
     and activation_code_hash = p_activation_code_hash
     and status = 'pending_activation'
     and notification_status = 'sent'
     and activation_code_expires_at > p_now
     and activation_attempts < 5
   order by created_at desc
   limit 1
   for update;

  if not found then
    update faisready_learner_entitlements
       set activation_attempts = least(activation_attempts + 1, 5),
           updated_at = p_now
     where lower(customer_email) = lower(trim(p_customer_email))
       and status = 'pending_activation'
       and activation_code_expires_at > p_now;
    return;
  end if;

  update faisready_learner_entitlements
     set status = 'active',
         activated_at = p_now,
         activation_code_hash = repeat('0', 64),
         updated_at = p_now
   where id = v_entitlement.id
   returning * into v_entitlement;

  insert into faisready_fulfillment_audit(entitlement_id, payment_reference, event_type)
  values (v_entitlement.id, v_entitlement.payment_reference, 'activation.succeeded');

  return next v_entitlement;
end;
$$;

create or replace function faisready_revoke_entitlement(
  p_payment_reference text,
  p_reason text,
  p_now timestamptz default now()
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  update faisready_learner_entitlements
     set status = 'revoked',
         revoked_at = p_now,
         revocation_reason = coalesce(nullif(trim(p_reason), ''), 'payment_reversed'),
         activation_code_hash = repeat('0', 64),
         updated_at = p_now
   where payment_reference = p_payment_reference
     and status <> 'revoked';
  get diagnostics v_count = row_count;

  if v_count > 0 then
    insert into faisready_fulfillment_audit(payment_reference, event_type, detail)
    values (p_payment_reference, 'entitlement.revoked',
            jsonb_build_object('reason', coalesce(nullif(trim(p_reason), ''), 'payment_reversed')));
  end if;
  return v_count;
end;
$$;


create or replace function faisready_set_notification_state(
  p_entitlement_id text,
  p_notification_status text,
  p_provider_message_id text default null,
  p_now timestamptz default now()
) returns setof faisready_learner_entitlements
language plpgsql
security definer
set search_path = public, pg_temp
as $faisready$
declare
  v_row faisready_learner_entitlements%rowtype;
  v_event text;
begin
  if p_notification_status not in ('sent','failed') then
    raise exception 'Invalid notification status';
  end if;

  update faisready_learner_entitlements
     set notification_status = p_notification_status,
         notification_sent_at = case when p_notification_status = 'sent' then p_now else null end,
         notification_provider_id = case when p_notification_status = 'sent' then p_provider_message_id else null end,
         updated_at = p_now
   where id = p_entitlement_id
     and status = 'pending_activation'
  returning * into v_row;

  if not found then
    raise exception 'Pending FAISReady entitlement not found';
  end if;

  v_event := case when p_notification_status = 'sent' then 'notification.sent' else 'notification.failed' end;
  insert into faisready_fulfillment_audit(entitlement_id, payment_reference, event_type)
  values (v_row.id, v_row.payment_reference, v_event);

  return next v_row;
end;
$faisready$;

-- Do not grant execute to PUBLIC. Grant only to the trusted FAISReady service role
-- after creating that role in the owned runtime and confirming its secret handling.
revoke all on function faisready_create_pending_entitlement(text,text,text,text,text,char,timestamptz) from public;
revoke all on function faisready_activate_entitlement(text,char,char,timestamptz) from public;
revoke all on function faisready_revoke_entitlement(text,text,timestamptz) from public;
revoke all on function faisready_set_notification_state(text,text,text,timestamptz) from public;
