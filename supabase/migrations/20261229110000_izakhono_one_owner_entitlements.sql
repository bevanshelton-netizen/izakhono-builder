-- IZAKHONO ONE owner entitlement: separate permanent owner access from customer billing.
-- Owner privileges are granted only to an existing, active, email-verified linked account.
-- This does not alter customer plans, subscription state, payment records or billing.

begin;

create table if not exists one.owner_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  one_account_id uuid not null unique references public.vf_one_accounts(id) on delete cascade,
  entitlement_key text not null check (entitlement_key = 'platform_owner'),
  status text not null check (status in ('active', 'suspended')),
  unlimited_access boolean not null default true,
  quota_policy jsonb not null default '{"mode":"unlimited","product_imposed_limits":false,"capacity_limits":"actual_infrastructure_capacity_only"}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  granted_by text not null default 'verified_owner_bootstrap'
);

alter table one.owner_entitlements enable row level security;
revoke all on table one.owner_entitlements from public, anon, authenticated;
grant usage on schema one to service_role;
grant select, insert, update, delete on table one.owner_entitlements to service_role;

create or replace function public.iz_one_owner_entitlements_read(
  p_user_id uuid,
  p_one_account_id uuid
)
returns table (
  entitlement_key text,
  status text,
  unlimited_access boolean,
  quota_policy jsonb
)
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise insufficient_privilege using message = 'service_role_required';
  end if;

  return query
    select e.entitlement_key, e.status, e.unlimited_access, e.quota_policy
      from one.owner_entitlements as e
     where e.user_id = p_user_id
       and e.one_account_id = p_one_account_id
       and e.status = 'active';
end;
$function$;

revoke all on function public.iz_one_owner_entitlements_read(uuid, uuid) from public, anon, authenticated;
grant execute on function public.iz_one_owner_entitlements_read(uuid, uuid) to service_role;

insert into one.owner_entitlements (
  user_id, one_account_id, entitlement_key, status, unlimited_access, quota_policy, granted_by
)
select
  l.user_id,
  l.one_account_id,
  'platform_owner',
  'active',
  true,
  '{"mode":"unlimited","product_imposed_limits":false,"capacity_limits":"actual_infrastructure_capacity_only"}'::jsonb,
  'verified_izakhono_africa_owner'
from public.iz_core_vf_one_links as l
join public.vf_one_accounts as a on a.id = l.one_account_id
join auth.users as u on u.id = l.user_id
where a.public_slug = 'izakhono-africa-pty-ltd-7a31215b'
  and a.status = 'active'
  and u.email_confirmed_at is not null
  and lower(trim(a.owner_email)) = lower(trim(u.email))
on conflict (user_id) do update
  set status = 'active',
      unlimited_access = true,
      quota_policy = excluded.quota_policy,
      updated_at = now(),
      granted_by = excluded.granted_by
  where one.owner_entitlements.one_account_id = excluded.one_account_id;

commit;
