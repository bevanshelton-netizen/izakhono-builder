-- Business Engine commercial onboarding must always be attached to a verified owner.
-- The API route derives this ID from Supabase Auth; the database rejects null-owner calls too.

create or replace function public.create_business_engine_onboarding(
  p_business_name text,
  p_business_email text,
  p_plan text default 'START',
  p_domain text default null,
  p_owner_user_id uuid default null,
  p_monthly_ad_budget_cents bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_plan public.business_engine_plan_catalog%rowtype;
  v_slug text;
  v_workspace public.business_engine_workspaces%rowtype;
  v_campaign public.business_engine_campaigns%rowtype;
  v_order public.business_engine_commercial_orders%rowtype;
begin
  if p_owner_user_id is null then
    raise exception 'VERIFIED_OWNER_REQUIRED';
  end if;
  if trim(coalesce(p_business_name, '')) = '' then
    raise exception 'BUSINESS_NAME_REQUIRED';
  end if;
  if position('@' in trim(coalesce(p_business_email, ''))) = 0 then
    raise exception 'VALID_BUSINESS_EMAIL_REQUIRED';
  end if;

  select *
    into v_plan
    from public.business_engine_plan_catalog
   where plan = upper(p_plan)
     and active = true
   limit 1;
  if not found then
    raise exception 'ACTIVE_PLAN_NOT_FOUND';
  end if;
  if coalesce(p_monthly_ad_budget_cents, 0) < v_plan.monthly_ad_budget_cents then
    raise exception 'PLAN_MINIMUM_AD_BUDGET_NOT_MET';
  end if;

  v_slug := regexp_replace(lower(trim(p_business_name)), '[^a-z0-9]+', '-', 'g');
  v_slug := trim(both '-' from left(v_slug, 80));
  if v_slug = '' then v_slug := 'business'; end if;
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);

  insert into public.business_engine_workspaces(
    owner_user_id,business_name,business_email,slug,plan,lifecycle_status,monthly_ad_budget_cents
  )
  values(
    p_owner_user_id,trim(p_business_name),lower(trim(p_business_email)),v_slug,
    upper(p_plan),'onboarding',coalesce(p_monthly_ad_budget_cents,0)
  )
  returning * into v_workspace;

  insert into public.business_engine_campaigns(
    workspace_id,name,objective,channels,monthly_budget_cents,status,generated_plan
  )
  values(
    v_workspace.id,'Launch Growth Engine','lead_generation',
    array['website','whatsapp','social','search'],
    coalesce(p_monthly_ad_budget_cents,0),'draft',
    jsonb_build_object('plan',upper(p_plan),'domain',p_domain)
  )
  returning * into v_campaign;

  insert into public.business_engine_commercial_orders(
    workspace_id,customer_user_id,plan,business_name,business_email,domain,status,
    setup_amount_zar,monthly_amount_zar,idempotency_key,metadata
  )
  values(
    v_workspace.id,p_owner_user_id,upper(p_plan),trim(p_business_name),
    lower(trim(p_business_email)),nullif(trim(coalesce(p_domain,'')),''),'payment_pending',
    v_plan.setup_amount_zar,v_plan.monthly_amount_zar,'BE-'||v_workspace.id::text,
    jsonb_build_object('campaign_id',v_campaign.id,'plan_features',v_plan.features)
  )
  returning * into v_order;

  return jsonb_build_object(
    'workspace_id',v_workspace.id,
    'campaign_id',v_campaign.id,
    'order_id',v_order.id,
    'plan',v_order.plan,
    'setup_amount_zar',v_order.setup_amount_zar,
    'monthly_amount_zar',v_order.monthly_amount_zar,
    'status',v_order.status,
    'next_action','payment'
  );
end;
$function$;
