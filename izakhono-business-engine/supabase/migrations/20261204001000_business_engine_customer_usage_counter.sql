-- IZAKHONO Business Engine customer and usage counter
-- Apply to the approved IZAKHONO Business Engine Supabase project.
-- Only verified commercial orders count as paid. Browser redirects and pending orders never count.

create table if not exists public.business_engine_usage_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  event_type text not null check (event_type in (
    'growth_plan_generated',
    'lead_captured',
    'crm_record_created',
    'booking_requested',
    'booking_confirmed',
    'reception_conversation_handled',
    'website_published',
    'campaign_published'
  )),
  event_key text not null,
  source text not null default 'business_engine',
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (workspace_id, event_key)
);

create index if not exists business_engine_usage_workspace_time_idx
  on public.business_engine_usage_events (workspace_id, occurred_at desc);
create index if not exists business_engine_usage_type_time_idx
  on public.business_engine_usage_events (event_type, occurred_at desc);

alter table public.business_engine_usage_events enable row level security;

create or replace function public.record_business_engine_usage(
  p_workspace_id text,
  p_event_type text,
  p_event_key text,
  p_source text default 'business_engine',
  p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if coalesce(trim(p_workspace_id), '') = '' or coalesce(trim(p_event_key), '') = '' then
    raise exception 'workspace_id and event_key are required';
  end if;
  if p_event_type not in (
    'growth_plan_generated','lead_captured','crm_record_created',
    'booking_requested','booking_confirmed','reception_conversation_handled',
    'website_published','campaign_published'
  ) then
    raise exception 'unsupported usage event type';
  end if;
  if octet_length(coalesce(p_metadata, '{}'::jsonb)::text) > 2048 then
    raise exception 'usage metadata exceeds 2 KB';
  end if;
  if not exists (
    select 1 from public.business_engine_commercial_orders o
    where o.workspace_id::text = p_workspace_id
      and lower(coalesce(o.status, '')) in ('paid','provisioning','active')
  ) then
    raise exception 'usage can only be recorded for a verified paid workspace';
  end if;

  insert into public.business_engine_usage_events
    (workspace_id,event_type,event_key,source,metadata)
  values
    (p_workspace_id,p_event_type,p_event_key,coalesce(nullif(trim(p_source),''),'business_engine'),coalesce(p_metadata,'{}'::jsonb))
  on conflict (workspace_id, event_key) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.business_engine_usage_events where workspace_id=p_workspace_id and event_key=p_event_key;
  end if;
  return v_id;
end;
$$;

create or replace function public.get_business_engine_owner_metrics()
returns jsonb
language sql
security definer
set search_path = public
as $$
  with all_orders as (
    select o.*, lower(coalesce(o.business_email,'')) as customer_key,
      coalesce(nullif(upper(o.plan),''),'UNSPECIFIED') as package_key
    from public.business_engine_commercial_orders o
  ),
  paid_orders as (
    select * from all_orders where lower(coalesce(status,'')) in ('paid','provisioning','active')
  ),
  package_rows as (
    select package_key as package,
      count(*)::int as selected_orders,
      count(*) filter (where lower(coalesce(status,'')) in ('paid','provisioning','active'))::int as paid_orders,
      count(distinct customer_key) filter (where customer_key <> '' and lower(coalesce(status,'')) in ('paid','provisioning','active'))::int as paid_customers,
      count(distinct customer_key) filter (where customer_key <> '' and lower(coalesce(status,''))='active')::int as active_customers,
      coalesce(sum(coalesce(setup_amount_zar,0)+coalesce(monthly_amount_zar,0)) filter (where lower(coalesce(status,'')) in ('paid','provisioning','active')),0)::numeric(14,2) as verified_initial_value_zar
    from all_orders group by package_key
  ),
  paid_workspaces as (
    select distinct workspace_id::text as workspace_id from paid_orders where workspace_id is not null
  ),
  used_workspaces as (
    select distinct e.workspace_id from public.business_engine_usage_events e
    join paid_workspaces w on w.workspace_id=e.workspace_id
  ),
  usage_rows as (
    select e.event_type, count(*)::int as events,
      count(distinct e.workspace_id)::int as workspaces,
      max(e.occurred_at) as last_used_at
    from public.business_engine_usage_events e
    join paid_workspaces w on w.workspace_id=e.workspace_id
    group by e.event_type
  )
  select jsonb_build_object(
    'generated_at', now(),
    'totals', jsonb_build_object(
      'paid_customers', (select count(distinct customer_key)::int from paid_orders where customer_key <> ''),
      'paid_orders', (select count(*)::int from paid_orders),
      'selected_orders', (select count(*)::int from all_orders),
      'active_customers', (select count(distinct customer_key)::int from paid_orders where customer_key <> '' and lower(coalesce(status,''))='active'),
      'customers_used_system', (select count(distinct lower(o.business_email))::int from paid_orders o join public.business_engine_usage_events e on e.workspace_id=o.workspace_id::text where coalesce(o.business_email,'') <> ''),
      'used_workspaces', (select count(*)::int from used_workspaces),
      'usage_events', (select count(*)::int from public.business_engine_usage_events e join paid_workspaces w on w.workspace_id=e.workspace_id),
      'verified_initial_value_zar', (select coalesce(sum(coalesce(setup_amount_zar,0)+coalesce(monthly_amount_zar,0)),0)::numeric(14,2) from paid_orders)
    ),
    'packages', coalesce((select jsonb_agg(to_jsonb(p) order by p.package) from package_rows p),'[]'::jsonb),
    'usage', coalesce((select jsonb_agg(to_jsonb(u) order by u.event_type) from usage_rows u),'[]'::jsonb)
  );
$$;

revoke all on function public.record_business_engine_usage(text,text,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.get_business_engine_owner_metrics() from public, anon, authenticated;
grant execute on function public.record_business_engine_usage(text,text,text,text,jsonb) to service_role;
grant execute on function public.get_business_engine_owner_metrics() to service_role;

comment on table public.business_engine_usage_events is
  'Idempotent feature-use events for verified paid Business Engine workspaces; excludes registration and unverified checkout activity.';
