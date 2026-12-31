-- Verified member self-claim and partner-owned directory submissions.
CREATE OR REPLACE FUNCTION public.membership_claim_member(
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
  v_member public.membership_members%ROWTYPE;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: active tenant required'; END IF;

  SELECT lower(trim(email)) INTO v_email
    FROM auth.users
   WHERE id=p_actor_user_id AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'DENIED: verified email account required'; END IF;

  SELECT * INTO v_member
    FROM public.membership_members
   WHERE tenant_id=p_tenant_id AND email_normalized=v_email
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: no matching member record'; END IF;
  IF v_member.status NOT IN ('pending','active') THEN RAISE EXCEPTION 'DENIED: member record is not eligible'; END IF;
  IF NOT ((v_tenant.settings->'allowedMemberCategories') ? COALESCE(v_member.profile->>'memberCategory','')) THEN
    RAISE EXCEPTION 'DENIED: member category is not enabled for this tenant';
  END IF;
  IF v_member.fortress_subject_id IS NOT NULL AND v_member.fortress_subject_id <> p_actor_user_id::text THEN
    RAISE EXCEPTION 'DENIED: member identity is already linked';
  END IF;

  UPDATE public.membership_members
     SET fortress_subject_id=p_actor_user_id::text,updated_at=now()
   WHERE tenant_id=p_tenant_id AND id=v_member.id;

  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata)
  VALUES(p_tenant_id,p_actor_user_id::text,'member.identity_claim','member',v_member.id::text,'allowed',
         jsonb_build_object('memberCategory',v_member.profile->>'memberCategory','emailVerified',true));

  RETURN jsonb_build_object('memberId',v_member.id,'status',v_member.status,'memberCategory',v_member.profile->>'memberCategory');
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_sync_member_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_new_user_id uuid;
  v_old_user_id uuid;
BEGIN
  BEGIN
    v_new_user_id := NULLIF(NEW.fortress_subject_id,'')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    v_new_user_id := NULL;
  END;

  IF TG_OP='UPDATE' THEN
    BEGIN
      v_old_user_id := NULLIF(OLD.fortress_subject_id,'')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      v_old_user_id := NULL;
    END;
    IF v_old_user_id IS NOT NULL AND v_old_user_id IS DISTINCT FROM v_new_user_id THEN
      UPDATE public.membership_tenant_roles
         SET status='revoked'
       WHERE tenant_id=OLD.tenant_id AND user_id=v_old_user_id
         AND role='member' AND status='active';
    END IF;
  END IF;

  IF v_new_user_id IS NOT NULL THEN
    IF NEW.status='active' THEN
      INSERT INTO public.membership_tenant_roles(tenant_id,user_id,role,status)
      VALUES(NEW.tenant_id,v_new_user_id,'member','active')
      ON CONFLICT(tenant_id,user_id,role) DO UPDATE SET status='active';
    ELSE
      UPDATE public.membership_tenant_roles
         SET status='suspended'
       WHERE tenant_id=NEW.tenant_id AND user_id=v_new_user_id
         AND role='member' AND status='active';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS membership_sync_member_role_trigger ON public.membership_members;
CREATE TRIGGER membership_sync_member_role_trigger
AFTER INSERT OR UPDATE OF status, fortress_subject_id ON public.membership_members
FOR EACH ROW EXECUTE FUNCTION public.membership_sync_member_role();

CREATE OR REPLACE FUNCTION public.membership_member_portal(
  p_tenant_id uuid,
  p_actor_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_member public.membership_members%ROWTYPE;
BEGIN
  SELECT * INTO v_member
    FROM public.membership_members
   WHERE tenant_id=p_tenant_id
     AND fortress_subject_id=p_actor_user_id::text
     AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: active claimed member required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership_tenant_roles
                  WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND role='member' AND status='active') THEN
    RAISE EXCEPTION 'DENIED: active member role required';
  END IF;

  RETURN jsonb_build_object(
    'member',jsonb_build_object(
      'id',v_member.id,'displayName',v_member.display_name,'email',v_member.email,
      'status',v_member.status,'profile',v_member.profile,'memberCategory',v_member.profile->>'memberCategory'
    ),
    'listings',COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',l.id,'name',l.name,'slug',l.slug,'summary',l.summary,'description',l.description,
        'category',l.category,'location',l.location,'contact',l.contact,
        'visibility',l.visibility,'moderationStatus',l.moderation_status
      ) ORDER BY l.created_at DESC)
      FROM public.membership_listings l
      WHERE l.tenant_id=p_tenant_id AND l.owner_member_id=v_member.id
    ),'[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_create_own_listing(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_tenant public.membership_tenants%ROWTYPE;
  v_member public.membership_members%ROWTYPE;
  v_name text;
  v_slug text;
  v_consent_ref text;
  v_location jsonb;
  v_contact jsonb;
  v_listing public.membership_listings%ROWTYPE;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: active tenant'; END IF;
  IF COALESCE((v_tenant.settings->>'publicDirectoryEnabled')::boolean,true)=false THEN
    RAISE EXCEPTION 'DENIED: public directory is disabled';
  END IF;

  SELECT * INTO v_member
    FROM public.membership_members
   WHERE tenant_id=p_tenant_id AND fortress_subject_id=p_actor_user_id::text AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: active claimed member required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership_tenant_roles
                  WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND role='member' AND status='active') THEN
    RAISE EXCEPTION 'DENIED: active member role required';
  END IF;
  IF NOT ((v_tenant.settings->'publicListingMemberCategories') ? COALESCE(v_member.profile->>'memberCategory','')) THEN
    RAISE EXCEPTION 'DENIED: member category is not eligible for public directory';
  END IF;
  IF COALESCE((v_tenant.settings->>'workplacePartnerDirectoryRequiresConsent')::boolean,false)
     AND COALESCE((p_payload->>'directory_consent')::boolean,false)=false THEN
    RAISE EXCEPTION 'DENIED: explicit directory consent required';
  END IF;

  v_name := trim(COALESCE(p_payload->>'name',''));
  v_consent_ref := trim(COALESCE(p_payload->'attributes'->>'consentReference',''));
  v_location := COALESCE(p_payload->'location','{}'::jsonb);
  v_contact := COALESCE(p_payload->'contact','{}'::jsonb);
  IF length(v_name)<2 OR length(v_name)>180 THEN RAISE EXCEPTION 'INVALID: listing name'; END IF;
  IF v_consent_ref='' THEN RAISE EXCEPTION 'DENIED: signed consent record reference required'; END IF;
  IF COALESCE(v_contact->>'email','')='' AND COALESCE(v_contact->>'phone','')='' AND COALESCE(v_contact->>'website','')='' THEN
    RAISE EXCEPTION 'INVALID: at least one public contact channel is required';
  END IF;

  v_slug := trim(both '-' from regexp_replace(lower(v_name),'[^a-z0-9]+','-','g'));
  IF v_slug='' THEN RAISE EXCEPTION 'INVALID: listing slug'; END IF;

  INSERT INTO public.membership_listings(
    tenant_id,owner_member_id,listing_type,name,slug,summary,description,category,location,contact,attributes,visibility,moderation_status
  ) VALUES (
    p_tenant_id,v_member.id,'business',v_name,v_slug,
    COALESCE(p_payload->>'summary',''),COALESCE(p_payload->>'description',''),
    NULLIF(p_payload->>'category',''),v_location,v_contact,
    COALESCE(p_payload->'attributes','{}'::jsonb) || jsonb_build_object(
      'directoryConsent',true,'consentReference',v_consent_ref,
      'consentVersion',COALESCE(p_payload->'attributes'->>'consentVersion','edu-build-directory-consent-v1'),
      'consentTimestamp',now()
    ),
    'private','pending'
  ) RETURNING * INTO v_listing;

  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata)
  VALUES(p_tenant_id,p_actor_user_id::text,'listing.create_own','listing',v_listing.id::text,'allowed',
         jsonb_build_object('memberId',v_member.id,'consentReference',v_consent_ref));

  RETURN jsonb_build_object('listingId',v_listing.id,'visibility',v_listing.visibility,'moderationStatus',v_listing.moderation_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.membership_claim_member(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.membership_member_portal(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.membership_create_own_listing(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.membership_claim_member(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_member_portal(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_create_own_listing(uuid,uuid,jsonb) TO service_role;
 THEN
    UPDATE public.membership_tenant_roles
       SET status='revoked'
     WHERE tenant_id=OLD.tenant_id AND user_id=OLD.fortress_subject_id::uuid
       AND role='member' AND status='active';
  END IF;

  IF NEW.fortress_subject_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
$function$;

DROP TRIGGER IF EXISTS membership_sync_member_role_trigger ON public.membership_members;
CREATE TRIGGER membership_sync_member_role_trigger
AFTER INSERT OR UPDATE OF status, fortress_subject_id ON public.membership_members
FOR EACH ROW EXECUTE FUNCTION public.membership_sync_member_role();

CREATE OR REPLACE FUNCTION public.membership_member_portal(
  p_tenant_id uuid,
  p_actor_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_member public.membership_members%ROWTYPE;
BEGIN
  SELECT * INTO v_member
    FROM public.membership_members
   WHERE tenant_id=p_tenant_id
     AND fortress_subject_id=p_actor_user_id::text
     AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: active claimed member required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership_tenant_roles
                  WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND role='member' AND status='active') THEN
    RAISE EXCEPTION 'DENIED: active member role required';
  END IF;

  RETURN jsonb_build_object(
    'member',jsonb_build_object(
      'id',v_member.id,'displayName',v_member.display_name,'email',v_member.email,
      'status',v_member.status,'profile',v_member.profile,'memberCategory',v_member.profile->>'memberCategory'
    ),
    'listings',COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',l.id,'name',l.name,'slug',l.slug,'summary',l.summary,'description',l.description,
        'category',l.category,'location',l.location,'contact',l.contact,
        'visibility',l.visibility,'moderationStatus',l.moderation_status
      ) ORDER BY l.created_at DESC)
      FROM public.membership_listings l
      WHERE l.tenant_id=p_tenant_id AND l.owner_member_id=v_member.id
    ),'[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_create_own_listing(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_tenant public.membership_tenants%ROWTYPE;
  v_member public.membership_members%ROWTYPE;
  v_name text;
  v_slug text;
  v_consent_ref text;
  v_location jsonb;
  v_contact jsonb;
  v_listing public.membership_listings%ROWTYPE;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: active tenant'; END IF;
  IF COALESCE((v_tenant.settings->>'publicDirectoryEnabled')::boolean,true)=false THEN
    RAISE EXCEPTION 'DENIED: public directory is disabled';
  END IF;

  SELECT * INTO v_member
    FROM public.membership_members
   WHERE tenant_id=p_tenant_id AND fortress_subject_id=p_actor_user_id::text AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: active claimed member required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership_tenant_roles
                  WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND role='member' AND status='active') THEN
    RAISE EXCEPTION 'DENIED: active member role required';
  END IF;
  IF NOT ((v_tenant.settings->'publicListingMemberCategories') ? COALESCE(v_member.profile->>'memberCategory','')) THEN
    RAISE EXCEPTION 'DENIED: member category is not eligible for public directory';
  END IF;
  IF COALESCE((v_tenant.settings->>'workplacePartnerDirectoryRequiresConsent')::boolean,false)
     AND COALESCE((p_payload->>'directory_consent')::boolean,false)=false THEN
    RAISE EXCEPTION 'DENIED: explicit directory consent required';
  END IF;

  v_name := trim(COALESCE(p_payload->>'name',''));
  v_consent_ref := trim(COALESCE(p_payload->'attributes'->>'consentReference',''));
  v_location := COALESCE(p_payload->'location','{}'::jsonb);
  v_contact := COALESCE(p_payload->'contact','{}'::jsonb);
  IF length(v_name)<2 OR length(v_name)>180 THEN RAISE EXCEPTION 'INVALID: listing name'; END IF;
  IF v_consent_ref='' THEN RAISE EXCEPTION 'DENIED: signed consent record reference required'; END IF;
  IF COALESCE(v_contact->>'email','')='' AND COALESCE(v_contact->>'phone','')='' AND COALESCE(v_contact->>'website','')='' THEN
    RAISE EXCEPTION 'INVALID: at least one public contact channel is required';
  END IF;

  v_slug := trim(both '-' from regexp_replace(lower(v_name),'[^a-z0-9]+','-','g'));
  IF v_slug='' THEN RAISE EXCEPTION 'INVALID: listing slug'; END IF;

  INSERT INTO public.membership_listings(
    tenant_id,owner_member_id,listing_type,name,slug,summary,description,category,location,contact,attributes,visibility,moderation_status
  ) VALUES (
    p_tenant_id,v_member.id,'business',v_name,v_slug,
    COALESCE(p_payload->>'summary',''),COALESCE(p_payload->>'description',''),
    NULLIF(p_payload->>'category',''),v_location,v_contact,
    COALESCE(p_payload->'attributes','{}'::jsonb) || jsonb_build_object(
      'directoryConsent',true,'consentReference',v_consent_ref,
      'consentVersion',COALESCE(p_payload->'attributes'->>'consentVersion','edu-build-directory-consent-v1'),
      'consentTimestamp',now()
    ),
    'private','pending'
  ) RETURNING * INTO v_listing;

  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata)
  VALUES(p_tenant_id,p_actor_user_id::text,'listing.create_own','listing',v_listing.id::text,'allowed',
         jsonb_build_object('memberId',v_member.id,'consentReference',v_consent_ref));

  RETURN jsonb_build_object('listingId',v_listing.id,'visibility',v_listing.visibility,'moderationStatus',v_listing.moderation_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.membership_claim_member(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.membership_member_portal(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.membership_create_own_listing(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.membership_claim_member(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_member_portal(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_create_own_listing(uuid,uuid,jsonb) TO service_role;
 THEN
    IF NEW.status='active' THEN
      INSERT INTO public.membership_tenant_roles(tenant_id,user_id,role,status)
      VALUES(NEW.tenant_id,NEW.fortress_subject_id::uuid,'member','active')
      ON CONFLICT(tenant_id,user_id,role) DO UPDATE SET status='active';
    ELSE
      UPDATE public.membership_tenant_roles
         SET status='suspended'
       WHERE tenant_id=NEW.tenant_id AND user_id=NEW.fortress_subject_id::uuid
         AND role='member' AND status='active';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS membership_sync_member_role_trigger ON public.membership_members;
CREATE TRIGGER membership_sync_member_role_trigger
AFTER INSERT OR UPDATE OF status, fortress_subject_id ON public.membership_members
FOR EACH ROW EXECUTE FUNCTION public.membership_sync_member_role();

CREATE OR REPLACE FUNCTION public.membership_member_portal(
  p_tenant_id uuid,
  p_actor_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_member public.membership_members%ROWTYPE;
BEGIN
  SELECT * INTO v_member
    FROM public.membership_members
   WHERE tenant_id=p_tenant_id
     AND fortress_subject_id=p_actor_user_id::text
     AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: active claimed member required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership_tenant_roles
                  WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND role='member' AND status='active') THEN
    RAISE EXCEPTION 'DENIED: active member role required';
  END IF;

  RETURN jsonb_build_object(
    'member',jsonb_build_object(
      'id',v_member.id,'displayName',v_member.display_name,'email',v_member.email,
      'status',v_member.status,'profile',v_member.profile,'memberCategory',v_member.profile->>'memberCategory'
    ),
    'listings',COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',l.id,'name',l.name,'slug',l.slug,'summary',l.summary,'description',l.description,
        'category',l.category,'location',l.location,'contact',l.contact,
        'visibility',l.visibility,'moderationStatus',l.moderation_status
      ) ORDER BY l.created_at DESC)
      FROM public.membership_listings l
      WHERE l.tenant_id=p_tenant_id AND l.owner_member_id=v_member.id
    ),'[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_create_own_listing(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_tenant public.membership_tenants%ROWTYPE;
  v_member public.membership_members%ROWTYPE;
  v_name text;
  v_slug text;
  v_consent_ref text;
  v_location jsonb;
  v_contact jsonb;
  v_listing public.membership_listings%ROWTYPE;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: active tenant'; END IF;
  IF COALESCE((v_tenant.settings->>'publicDirectoryEnabled')::boolean,true)=false THEN
    RAISE EXCEPTION 'DENIED: public directory is disabled';
  END IF;

  SELECT * INTO v_member
    FROM public.membership_members
   WHERE tenant_id=p_tenant_id AND fortress_subject_id=p_actor_user_id::text AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'DENIED: active claimed member required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership_tenant_roles
                  WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND role='member' AND status='active') THEN
    RAISE EXCEPTION 'DENIED: active member role required';
  END IF;
  IF NOT ((v_tenant.settings->'publicListingMemberCategories') ? COALESCE(v_member.profile->>'memberCategory','')) THEN
    RAISE EXCEPTION 'DENIED: member category is not eligible for public directory';
  END IF;
  IF COALESCE((v_tenant.settings->>'workplacePartnerDirectoryRequiresConsent')::boolean,false)
     AND COALESCE((p_payload->>'directory_consent')::boolean,false)=false THEN
    RAISE EXCEPTION 'DENIED: explicit directory consent required';
  END IF;

  v_name := trim(COALESCE(p_payload->>'name',''));
  v_consent_ref := trim(COALESCE(p_payload->'attributes'->>'consentReference',''));
  v_location := COALESCE(p_payload->'location','{}'::jsonb);
  v_contact := COALESCE(p_payload->'contact','{}'::jsonb);
  IF length(v_name)<2 OR length(v_name)>180 THEN RAISE EXCEPTION 'INVALID: listing name'; END IF;
  IF v_consent_ref='' THEN RAISE EXCEPTION 'DENIED: signed consent record reference required'; END IF;
  IF COALESCE(v_contact->>'email','')='' AND COALESCE(v_contact->>'phone','')='' AND COALESCE(v_contact->>'website','')='' THEN
    RAISE EXCEPTION 'INVALID: at least one public contact channel is required';
  END IF;

  v_slug := trim(both '-' from regexp_replace(lower(v_name),'[^a-z0-9]+','-','g'));
  IF v_slug='' THEN RAISE EXCEPTION 'INVALID: listing slug'; END IF;

  INSERT INTO public.membership_listings(
    tenant_id,owner_member_id,listing_type,name,slug,summary,description,category,location,contact,attributes,visibility,moderation_status
  ) VALUES (
    p_tenant_id,v_member.id,'business',v_name,v_slug,
    COALESCE(p_payload->>'summary',''),COALESCE(p_payload->>'description',''),
    NULLIF(p_payload->>'category',''),v_location,v_contact,
    COALESCE(p_payload->'attributes','{}'::jsonb) || jsonb_build_object(
      'directoryConsent',true,'consentReference',v_consent_ref,
      'consentVersion',COALESCE(p_payload->'attributes'->>'consentVersion','edu-build-directory-consent-v1'),
      'consentTimestamp',now()
    ),
    'private','pending'
  ) RETURNING * INTO v_listing;

  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata)
  VALUES(p_tenant_id,p_actor_user_id::text,'listing.create_own','listing',v_listing.id::text,'allowed',
         jsonb_build_object('memberId',v_member.id,'consentReference',v_consent_ref));

  RETURN jsonb_build_object('listingId',v_listing.id,'visibility',v_listing.visibility,'moderationStatus',v_listing.moderation_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.membership_claim_member(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.membership_member_portal(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.membership_create_own_listing(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.membership_claim_member(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_member_portal(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_create_own_listing(uuid,uuid,jsonb) TO service_role;
