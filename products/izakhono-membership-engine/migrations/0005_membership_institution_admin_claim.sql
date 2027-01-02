-- One-time institutional admin claim. A verified mailbox must match the institution's configured admin email.
CREATE OR REPLACE FUNCTION public.membership_claim_tenant(
  p_tenant_id uuid,
  p_actor_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_tenant public.membership_tenants%ROWTYPE;
  v_email text;
BEGIN
  IF p_tenant_id IS NULL OR p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'DENIED: tenant and authenticated user are required';
  END IF;

  SELECT * INTO v_tenant
    FROM public.membership_tenants
   WHERE id = p_tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: tenant'; END IF;

  SELECT lower(trim(email)) INTO v_email
    FROM auth.users
   WHERE id = p_actor_user_id
     AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL OR v_email <> lower(trim(COALESCE(v_tenant.settings->>'institutionAdminEmail',''))) THEN
    RAISE EXCEPTION 'DENIED: verified institutional admin email required';
  END IF;

  IF v_tenant.status <> 'pending' THEN
    RAISE EXCEPTION 'DENIED: tenant is not awaiting its first administrator';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.membership_tenant_roles
     WHERE tenant_id = p_tenant_id AND role = 'tenant_admin' AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'DENIED: institutional administrator has already been claimed';
  END IF;

  INSERT INTO public.membership_tenant_roles(tenant_id,user_id,role,status,assigned_by)
  VALUES(p_tenant_id,p_actor_user_id,'tenant_admin','active',p_actor_user_id)
  ON CONFLICT (tenant_id,user_id,role) DO NOTHING;

  UPDATE public.membership_tenants
     SET status='active',
         settings=settings || jsonb_build_object('ownerAssignmentStatus','claimed'),
         updated_at=now()
   WHERE id=p_tenant_id;

  INSERT INTO public.membership_audit_events(
    tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata
  ) VALUES (
    p_tenant_id,p_actor_user_id::text,'tenant.admin_claim','tenant',p_tenant_id::text,'allowed',
    jsonb_build_object('verifiedInstitutionalEmail',v_email,'role','tenant_admin')
  );

  RETURN jsonb_build_object('tenantId',p_tenant_id,'status','active','role','tenant_admin');
END;
$function$;

REVOKE ALL ON FUNCTION public.membership_claim_tenant(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.membership_claim_tenant(uuid,uuid) TO service_role;
