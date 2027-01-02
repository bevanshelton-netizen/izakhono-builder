-- Transactional membership operations. Called only by the verified IZAKHONO WebStart API using service_role.
CREATE OR REPLACE FUNCTION public.membership_execute(
  p_action text,
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_tenant public.membership_tenants%ROWTYPE;
  v_roles text[] := ARRAY[]::text[];
  v_settings jsonb;
  v_member public.membership_members%ROWTYPE;
  v_listing public.membership_listings%ROWTYPE;
  v_plan public.membership_plans%ROWTYPE;
  v_id uuid;
  v_category text;
  v_email text;
  v_name text;
  v_slug text;
  v_decision text;
  v_result jsonb;
BEGIN
  IF p_actor_user_id IS NULL OR p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'DENIED: actor and tenant context are required';
  END IF;

  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id = p_tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: tenant'; END IF;
  v_settings := COALESCE(v_tenant.settings, '{}'::jsonb);

  SELECT COALESCE(array_agg(role), ARRAY[]::text[])
    INTO v_roles
    FROM public.membership_tenant_roles
   WHERE tenant_id = p_tenant_id AND user_id = p_actor_user_id AND status = 'active';

  IF p_action IN ('tenant.summary','members.list','member.enroll','member.approve','listings.list','listing.create','plan.create','subscription.create')
     AND NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN
    RAISE EXCEPTION 'DENIED: tenant administrator or membership manager role required';
  END IF;
  IF p_action = 'listing.moderate'
     AND NOT (v_roles && ARRAY['tenant_admin','directory_moderator']) THEN
    RAISE EXCEPTION 'DENIED: directory moderator role required';
  END IF;

  IF p_action = 'tenant.summary' THEN
    RETURN jsonb_build_object(
      'tenant', jsonb_build_object('id',v_tenant.id,'slug',v_tenant.slug,'displayName',v_tenant.display_name,'status',v_tenant.status,'settings',v_settings),
      'counts', jsonb_build_object(
        'members',(SELECT count(*) FROM public.membership_members WHERE tenant_id=p_tenant_id),
        'activeMembers',(SELECT count(*) FROM public.membership_members WHERE tenant_id=p_tenant_id AND status='active'),
        'pendingMembers',(SELECT count(*) FROM public.membership_members WHERE tenant_id=p_tenant_id AND status='pending'),
        'listings',(SELECT count(*) FROM public.membership_listings WHERE tenant_id=p_tenant_id),
        'publicListings',(SELECT count(*) FROM public.membership_listings WHERE tenant_id=p_tenant_id AND visibility='public' AND moderation_status='approved'),
        'openLeads',(SELECT count(*) FROM public.membership_leads WHERE tenant_id=p_tenant_id AND status IN ('new','assigned'))
      )
    );
  ELSIF p_action = 'members.list' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id',id,'email',email,'displayName',display_name,'status',status,'profile',profile,'joinedAt',joined_at
    ) ORDER BY joined_at DESC),'[]'::jsonb)
    INTO v_result FROM public.membership_members WHERE tenant_id=p_tenant_id;
    RETURN v_result;
  ELSIF p_action = 'member.enroll' THEN
    v_email := lower(trim(COALESCE(p_payload->>'email','')));
    v_name := trim(COALESCE(p_payload->>'display_name',''));
    v_category := COALESCE(NULLIF(trim(p_payload->>'member_category'),''),'member');
    IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'INVALID: valid email required'; END IF;
    IF v_name = '' THEN RAISE EXCEPTION 'INVALID: display name required'; END IF;
    IF jsonb_typeof(v_settings->'allowedMemberCategories')='array'
       AND NOT ((v_settings->'allowedMemberCategories') ? v_category) THEN
      RAISE EXCEPTION 'DENIED: member category is not enabled for this tenant';
    END IF;
    INSERT INTO public.membership_members(tenant_id,email,email_normalized,display_name,status,profile,privacy_notice_version)
    VALUES(p_tenant_id,v_email,v_email,v_name,'pending',jsonb_build_object('memberCategory',v_category),NULLIF(p_payload->>'privacy_notice_version',''))
    RETURNING id INTO v_id;
    INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata)
    VALUES(p_tenant_id,p_actor_user_id::text,'member.enroll','member',v_id::text,'allowed',jsonb_build_object('memberCategory',v_category));
    RETURN jsonb_build_object('id',v_id,'email',v_email,'displayName',v_name,'status','pending','memberCategory',v_category);
  ELSIF p_action = 'member.approve' THEN
    v_id := NULLIF(p_payload->>'member_id','')::uuid;
    UPDATE public.membership_members SET status='active',updated_at=now()
     WHERE tenant_id=p_tenant_id AND id=v_id AND status='pending'
     RETURNING * INTO v_member;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: pending member'; END IF;
    INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
    VALUES(p_tenant_id,p_actor_user_id::text,'member.approve','member',v_id::text,'allowed');
    RETURN jsonb_build_object('id',v_member.id,'status',v_member.status,'memberCategory',v_member.profile->>'memberCategory');
  ELSIF p_action = 'listing.create' THEN
    v_id := NULLIF(p_payload->>'owner_member_id','')::uuid;
    v_category := NULL;
    IF v_id IS NOT NULL THEN
      SELECT * INTO v_member FROM public.membership_members WHERE tenant_id=p_tenant_id AND id=v_id AND status='active';
      IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: listing owner must be an active tenant member'; END IF;
      v_category := v_member.profile->>'memberCategory';
    END IF;
    IF jsonb_typeof(v_settings->'publicListingMemberCategories')='array' THEN
      IF v_id IS NULL OR NOT ((v_settings->'publicListingMemberCategories') ? COALESCE(v_category,'')) THEN
        RAISE EXCEPTION 'DENIED: member category is not eligible for the public directory';
      END IF;
    END IF;
    IF COALESCE((v_settings->>'publicStudentDirectory')::boolean,true)=false AND v_category='student' THEN
      RAISE EXCEPTION 'DENIED: student profiles cannot appear in the public directory';
    END IF;
    IF COALESCE((v_settings->>'workplacePartnerDirectoryRequiresConsent')::boolean,false)
       AND COALESCE((p_payload->>'directory_consent')::boolean,false) IS NOT TRUE THEN
      RAISE EXCEPTION 'DENIED: explicit workplace partner directory consent is required';
    END IF;
    v_name := trim(COALESCE(p_payload->>'name',''));
    IF v_name='' THEN RAISE EXCEPTION 'INVALID: listing name required'; END IF;
    v_slug := trim(both '-' from regexp_replace(lower(v_name),'[^a-z0-9]+','-','g'));
    INSERT INTO public.membership_listings(
      tenant_id,owner_member_id,listing_type,name,slug,summary,description,category,location,contact,attributes
    ) VALUES (
      p_tenant_id,v_id,COALESCE(NULLIF(p_payload->>'listing_type',''),'business'),v_name,v_slug,
      COALESCE(p_payload->>'summary',''),COALESCE(p_payload->>'description',''),NULLIF(p_payload->>'category',''),
      COALESCE(p_payload->'location','{}'::jsonb),COALESCE(p_payload->'contact','{}'::jsonb),
      COALESCE(p_payload->'attributes','{}'::jsonb) || jsonb_build_object('directoryConsent',COALESCE((p_payload->>'directory_consent')::boolean,false),'consentTimestamp',CASE WHEN COALESCE((p_payload->>'directory_consent')::boolean,false) THEN now() ELSE NULL END)
    ) RETURNING id INTO v_id;
    INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
    VALUES(p_tenant_id,p_actor_user_id::text,'listing.create','listing',v_id::text,'allowed');
    RETURN jsonb_build_object('id',v_id,'status','pending','visibility','private');
  ELSIF p_action = 'listing.moderate' THEN
    v_id := NULLIF(p_payload->>'listing_id','')::uuid;
    v_decision := p_payload->>'decision';
    IF v_decision NOT IN ('approved','rejected','suspended') THEN RAISE EXCEPTION 'INVALID: moderation decision'; END IF;
    SELECT * INTO v_listing FROM public.membership_listings WHERE tenant_id=p_tenant_id AND id=v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: listing'; END IF;
    IF v_decision='approved' THEN
      IF jsonb_typeof(v_settings->'publicListingMemberCategories')='array' THEN
        SELECT * INTO v_member FROM public.membership_members
         WHERE tenant_id=p_tenant_id AND id=v_listing.owner_member_id AND status='active';
        IF NOT FOUND OR NOT ((v_settings->'publicListingMemberCategories') ? COALESCE(v_member.profile->>'memberCategory','')) THEN
          RAISE EXCEPTION 'DENIED: listing owner is not eligible for the public directory';
        END IF;
      END IF;
      IF COALESCE((v_settings->>'publicStudentDirectory')::boolean,true)=false
         AND EXISTS (SELECT 1 FROM public.membership_members WHERE tenant_id=p_tenant_id AND id=v_listing.owner_member_id AND profile->>'memberCategory'='student') THEN
        RAISE EXCEPTION 'DENIED: student profiles cannot be published';
      END IF;
      IF COALESCE((v_settings->>'workplacePartnerDirectoryRequiresConsent')::boolean,false)
         AND COALESCE((v_listing.attributes->>'directoryConsent')::boolean,false) IS NOT TRUE THEN
        RAISE EXCEPTION 'DENIED: workplace partner consent is not recorded';
      END IF;
    END IF;
    UPDATE public.membership_listings
       SET moderation_status=v_decision,visibility=CASE WHEN v_decision='approved' THEN 'public' ELSE 'private' END,updated_at=now()
     WHERE tenant_id=p_tenant_id AND id=v_id;
    INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
    VALUES(p_tenant_id,p_actor_user_id::text,'listing.moderate.'||v_decision,'listing',v_id::text,'allowed');
    RETURN jsonb_build_object('id',v_id,'moderationStatus',v_decision,'visibility',CASE WHEN v_decision='approved' THEN 'public' ELSE 'private' END);
  ELSIF p_action = 'plan.create' THEN
    IF COALESCE((v_settings->>'membershipSubscriptionsEnabled')::boolean,true)=false THEN
      RAISE EXCEPTION 'DENIED: membership subscriptions are disabled for this tenant';
    END IF;
    v_name := trim(COALESCE(p_payload->>'name',''));
    IF v_name='' OR COALESCE((p_payload->>'amount_minor')::bigint,-1)<0 THEN RAISE EXCEPTION 'INVALID: plan name and non-negative amount required'; END IF;
    IF COALESCE(p_payload->>'currency','') !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'INVALID: currency'; END IF;
    IF COALESCE(p_payload->>'billing_interval','') NOT IN ('once','monthly','quarterly','annual') THEN RAISE EXCEPTION 'INVALID: billing interval'; END IF;
    INSERT INTO public.membership_plans(tenant_id,name,description,amount_minor,currency,billing_interval,trial_days,benefits,status)
    VALUES(p_tenant_id,v_name,COALESCE(p_payload->>'description',''),(p_payload->>'amount_minor')::bigint,p_payload->>'currency',p_payload->>'billing_interval',COALESCE((p_payload->>'trial_days')::integer,0),COALESCE(p_payload->'benefits','[]'::jsonb),'draft')
    RETURNING id INTO v_id;
    INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
    VALUES(p_tenant_id,p_actor_user_id::text,'plan.create','plan',v_id::text,'allowed');
    RETURN jsonb_build_object('id',v_id,'status','draft');
  ELSIF p_action = 'subscription.create' THEN
    IF COALESCE((v_settings->>'membershipSubscriptionsEnabled')::boolean,true)=false THEN
      RAISE EXCEPTION 'DENIED: membership subscriptions are disabled for this tenant';
    END IF;
    SELECT * INTO v_member FROM public.membership_members WHERE tenant_id=p_tenant_id AND id=NULLIF(p_payload->>'member_id','')::uuid AND status='active';
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: active member'; END IF;
    SELECT * INTO v_plan FROM public.membership_plans WHERE tenant_id=p_tenant_id AND id=NULLIF(p_payload->>'plan_id','')::uuid AND status='active';
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: active plan'; END IF;
    INSERT INTO public.membership_subscriptions(tenant_id,member_id,plan_id,status,currency,amount_minor,provider)
    VALUES(p_tenant_id,v_member.id,v_plan.id,'pending',v_plan.currency,v_plan.amount_minor,'ikhokha')
    RETURNING id INTO v_id;
    INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
    VALUES(p_tenant_id,p_actor_user_id::text,'subscription.create','subscription',v_id::text,'allowed');
    RETURN jsonb_build_object('id',v_id,'status','pending','provider','ikhokha');
  ELSIF p_action = 'listings.list' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'slug',slug,'summary',summary,'category',category,'visibility',visibility,'moderationStatus',moderation_status
    ) ORDER BY created_at DESC),'[]'::jsonb)
    INTO v_result FROM public.membership_listings WHERE tenant_id=p_tenant_id;
    RETURN v_result;
  ELSE
    RAISE EXCEPTION 'INVALID: unsupported membership action';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.membership_execute(text,uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.membership_execute(text,uuid,uuid,jsonb) TO service_role;
