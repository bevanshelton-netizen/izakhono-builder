-- Bind each activated RE5 entitlement to an authenticated IZAKHONO Core learner.
-- Apply after 008 and 009 on the owned PostgreSQL runtime.

alter table faisready_learner_entitlements
  add column if not exists learner_user_id text;

create index if not exists faisready_entitlements_learner_course_idx
  on faisready_learner_entitlements (learner_user_id, course_id, status)
  where learner_user_id is not null;

drop function if exists faisready_activate_entitlement(text,char,char,timestamptz);

create or replace function faisready_activate_entitlement(
  p_customer_email text,
  p_activation_code_hash char(64),
  p_email_rate_key char(64),
  p_learner_user_id text,
  p_now timestamptz default now()
) returns setof faisready_learner_entitlements
language plpgsql
security definer
set search_path = public, pg_temp
as $faisready$
declare
  v_attempts integer;
  v_entitlement faisready_learner_entitlements%rowtype;
begin
  if p_learner_user_id is null or length(trim(p_learner_user_id)) = 0 then
    raise exception 'Authenticated learner identity is required';
  end if;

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
     and (learner_user_id is null or learner_user_id = p_learner_user_id)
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
         learner_user_id = p_learner_user_id,
         activated_at = p_now,
         activation_code_hash = repeat('0', 64),
         updated_at = p_now
   where id = v_entitlement.id
   returning * into v_entitlement;

  insert into faisready_fulfillment_audit(entitlement_id, payment_reference, event_type, detail)
  values (
    v_entitlement.id,
    v_entitlement.payment_reference,
    'activation.succeeded',
    jsonb_build_object('learner_user_id', p_learner_user_id)
  );

  return next v_entitlement;
end;
$faisready$;

create or replace function faisready_has_active_entitlement(
  p_learner_user_id text,
  p_course_id text
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from faisready_learner_entitlements
     where learner_user_id = p_learner_user_id
       and course_id = p_course_id
       and status = 'active'
  );
$$;

create or replace function faisready_list_active_courses(
  p_learner_user_id text
) returns table(course_id text, course_name text, activated_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.course_id, e.course_name, e.activated_at
    from faisready_learner_entitlements e
   where e.learner_user_id = p_learner_user_id
     and e.status = 'active'
   order by e.activated_at desc;
$$;

revoke all on function faisready_activate_entitlement(text,char,char,text,timestamptz) from public;
revoke all on function faisready_has_active_entitlement(text,text) from public;
revoke all on function faisready_list_active_courses(text) from public;
