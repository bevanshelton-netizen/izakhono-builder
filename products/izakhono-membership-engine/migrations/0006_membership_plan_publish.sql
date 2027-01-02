-- Explicit plan publication prevents accidental sale of unfinished membership products.
CREATE OR REPLACE FUNCTION public.membership_publish_plan(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_plan_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_tenant public.membership_tenants%ROWTYPE;
  v_plan public.membership_plans%ROWTYPE;
  v_roles text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: tenant'; END IF;
  SELECT COALESCE(array_agg(role),ARRAY[]::text[]) INTO v_roles
    FROM public.membership_tenant_roles
   WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND status='active';
  IF NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN
    RAISE EXCEPTION 'DENIED: tenant administrator or membership manager role required';
  END IF;
  IF COALESCE((v_tenant.settings->>'membershipSubscriptionsEnabled')::boolean,true)=false THEN
    RAISE EXCEPTION 'DENIED: membership subscriptions are disabled for this tenant';
  END IF;
  SELECT * INTO v_plan FROM public.membership_plans WHERE tenant_id=p_tenant_id AND id=p_plan_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: plan'; END IF;
  IF v_plan.status <> 'draft' THEN RAISE EXCEPTION 'INVALID: only draft plans can be published'; END IF;
  UPDATE public.membership_plans SET status='active',updated_at=now()
   WHERE tenant_id=p_tenant_id AND id=p_plan_id;
  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
  VALUES(p_tenant_id,p_actor_user_id::text,'plan.publish','plan',p_plan_id::text,'allowed');
  RETURN jsonb_build_object('id',p_plan_id,'status','active');
END;
$function$;

REVOKE ALL ON FUNCTION public.membership_publish_plan(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.membership_publish_plan(uuid,uuid,uuid) TO service_role;
