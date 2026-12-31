-- Tenant-scoped public content and event publishing for the membership directory.
CREATE OR REPLACE FUNCTION public.membership_admin_list_content(p_tenant_id uuid,p_actor_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_rows jsonb; v_roles text[];
BEGIN
  SELECT COALESCE(array_agg(role),ARRAY[]::text[]) INTO v_roles FROM public.membership_tenant_roles
   WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND status='active';
  IF NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN RAISE EXCEPTION 'DENIED: content administration role required'; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'title',title,'slug',slug,'contentType',content_type,'body',body,
    'accessLevel',access_level,'status',status,'publishedAt',published_at) ORDER BY created_at DESC),'[]'::jsonb)
    INTO v_rows FROM public.membership_content WHERE tenant_id=p_tenant_id;
  RETURN v_rows;
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_admin_create_content(p_tenant_id uuid,p_actor_user_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_tenant public.membership_tenants%ROWTYPE; v_roles text[]; v_title text; v_slug text; v_type text; v_access text; v_row public.membership_content%ROWTYPE;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: active tenant'; END IF;
  SELECT COALESCE(array_agg(role),ARRAY[]::text[]) INTO v_roles FROM public.membership_tenant_roles
   WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND status='active';
  IF NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN RAISE EXCEPTION 'DENIED: content administration role required'; END IF;
  IF COALESCE((v_tenant.settings->>'publicContentEnabled')::boolean,true)=false THEN RAISE EXCEPTION 'DENIED: public content is disabled'; END IF;
  v_title:=trim(COALESCE(p_payload->>'title','')); v_type:=COALESCE(p_payload->>'content_type','announcement');
  v_access:=COALESCE(p_payload->>'access_level','public');
  v_slug:=trim(both '-' from regexp_replace(lower(COALESCE(NULLIF(p_payload->>'slug',''),v_title)),'[^a-z0-9]+','-','g'));
  IF length(v_title)<3 OR length(v_title)>180 THEN RAISE EXCEPTION 'INVALID: content title'; END IF;
  IF v_slug='' THEN RAISE EXCEPTION 'INVALID: content slug'; END IF;
  IF COALESCE((v_tenant.settings->>'publicContentOnly')::boolean,false) AND v_access<>'public' THEN
    RAISE EXCEPTION 'DENIED: this tenant may publish public content only';
  END IF;
  INSERT INTO public.membership_content(tenant_id,content_type,title,slug,body,access_level,status)
  VALUES(p_tenant_id,v_type,v_title,v_slug,COALESCE(p_payload->>'body',''),v_access,'draft')
  RETURNING * INTO v_row;
  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata)
  VALUES(p_tenant_id,p_actor_user_id::text,'content.create','content',v_row.id::text,'allowed',jsonb_build_object('contentType',v_type,'status','draft'));
  RETURN jsonb_build_object('id',v_row.id,'title',v_row.title,'slug',v_row.slug,'status',v_row.status);
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_admin_publish_content(p_tenant_id uuid,p_actor_user_id uuid,p_content_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_roles text[]; v_row public.membership_content%ROWTYPE;
BEGIN
  SELECT COALESCE(array_agg(role),ARRAY[]::text[]) INTO v_roles FROM public.membership_tenant_roles
   WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND status='active';
  IF NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN RAISE EXCEPTION 'DENIED: content administration role required'; END IF;
  SELECT * INTO v_row FROM public.membership_content WHERE tenant_id=p_tenant_id AND id=p_content_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: content'; END IF;
  IF v_row.status NOT IN ('draft','scheduled') THEN RAISE EXCEPTION 'INVALID: content is not publishable'; END IF;
  UPDATE public.membership_content SET status='published',published_at=now(),updated_at=now()
   WHERE tenant_id=p_tenant_id AND id=p_content_id;
  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
  VALUES(p_tenant_id,p_actor_user_id::text,'content.publish','content',p_content_id::text,'allowed');
  RETURN jsonb_build_object('id',p_content_id,'status','published');
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_public_content(p_tenant_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_tenant public.membership_tenants%ROWTYPE; v_rows jsonb;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND OR COALESCE((v_tenant.settings->>'publicContentEnabled')::boolean,true)=false THEN RETURN '[]'::jsonb; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'title',title,'slug',slug,'contentType',content_type,'body',body,'publishedAt',published_at)
    ORDER BY published_at DESC),'[]'::jsonb) INTO v_rows
    FROM public.membership_content WHERE tenant_id=p_tenant_id AND status='published' AND access_level='public';
  RETURN v_rows;
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_admin_list_events(p_tenant_id uuid,p_actor_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_rows jsonb; v_roles text[];
BEGIN
  SELECT COALESCE(array_agg(role),ARRAY[]::text[]) INTO v_roles FROM public.membership_tenant_roles
   WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND status='active';
  IF NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN RAISE EXCEPTION 'DENIED: event administration role required'; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'title',title,'slug',slug,'description',description,'startsAt',starts_at,
    'endsAt',ends_at,'venue',venue,'priceMinor',price_minor,'currency',currency,'status',status) ORDER BY starts_at),'[]'::jsonb)
    INTO v_rows FROM public.membership_events WHERE tenant_id=p_tenant_id;
  RETURN v_rows;
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_admin_create_event(p_tenant_id uuid,p_actor_user_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_tenant public.membership_tenants%ROWTYPE; v_roles text[]; v_title text; v_slug text; v_price bigint; v_row public.membership_events%ROWTYPE;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: active tenant'; END IF;
  SELECT COALESCE(array_agg(role),ARRAY[]::text[]) INTO v_roles FROM public.membership_tenant_roles
   WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND status='active';
  IF NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN RAISE EXCEPTION 'DENIED: event administration role required'; END IF;
  IF COALESCE((v_tenant.settings->>'publicEventsEnabled')::boolean,true)=false THEN RAISE EXCEPTION 'DENIED: public events are disabled'; END IF;
  v_title:=trim(COALESCE(p_payload->>'title',''));
  v_slug:=trim(both '-' from regexp_replace(lower(COALESCE(NULLIF(p_payload->>'slug',''),v_title)),'[^a-z0-9]+','-','g'));
  v_price:=COALESCE((p_payload->>'price_minor')::bigint,0);
  IF length(v_title)<3 OR length(v_title)>180 THEN RAISE EXCEPTION 'INVALID: event title'; END IF;
  IF v_slug='' THEN RAISE EXCEPTION 'INVALID: event slug'; END IF;
  IF v_price>0 AND COALESCE((v_tenant.settings->>'eventTicketingEnabled')::boolean,false)=false THEN
    RAISE EXCEPTION 'DENIED: paid event ticketing is not enabled for this tenant';
  END IF;
  INSERT INTO public.membership_events(tenant_id,title,slug,description,starts_at,ends_at,venue,price_minor,currency,status)
  VALUES(p_tenant_id,v_title,v_slug,COALESCE(p_payload->>'description',''),(p_payload->>'starts_at')::timestamptz,
    NULLIF(p_payload->>'ends_at','')::timestamptz,COALESCE(p_payload->'venue','{}'::jsonb),v_price,
    COALESCE(p_payload->>'currency','ZAR'),'draft') RETURNING * INTO v_row;
  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome,metadata)
  VALUES(p_tenant_id,p_actor_user_id::text,'event.create','event',v_row.id::text,'allowed',jsonb_build_object('status','draft'));
  RETURN jsonb_build_object('id',v_row.id,'title',v_row.title,'status',v_row.status);
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_admin_publish_event(p_tenant_id uuid,p_actor_user_id uuid,p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_roles text[]; v_row public.membership_events%ROWTYPE;
BEGIN
  SELECT COALESCE(array_agg(role),ARRAY[]::text[]) INTO v_roles FROM public.membership_tenant_roles
   WHERE tenant_id=p_tenant_id AND user_id=p_actor_user_id AND status='active';
  IF NOT (v_roles && ARRAY['tenant_admin','membership_manager']) THEN RAISE EXCEPTION 'DENIED: event administration role required'; END IF;
  SELECT * INTO v_row FROM public.membership_events WHERE tenant_id=p_tenant_id AND id=p_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: event'; END IF;
  IF v_row.status<>'draft' THEN RAISE EXCEPTION 'INVALID: event is not publishable'; END IF;
  IF v_row.starts_at<=now() THEN RAISE EXCEPTION 'INVALID: event start must be in the future'; END IF;
  UPDATE public.membership_events SET status='published',updated_at=now() WHERE tenant_id=p_tenant_id AND id=p_event_id;
  INSERT INTO public.membership_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,outcome)
  VALUES(p_tenant_id,p_actor_user_id::text,'event.publish','event',p_event_id::text,'allowed');
  RETURN jsonb_build_object('id',p_event_id,'status','published');
END;
$function$;

CREATE OR REPLACE FUNCTION public.membership_public_events(p_tenant_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public,pg_temp AS $function$
DECLARE v_tenant public.membership_tenants%ROWTYPE; v_rows jsonb;
BEGIN
  SELECT * INTO v_tenant FROM public.membership_tenants WHERE id=p_tenant_id AND status='active';
  IF NOT FOUND OR COALESCE((v_tenant.settings->>'publicEventsEnabled')::boolean,true)=false THEN RETURN '[]'::jsonb; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'title',title,'slug',slug,'description',description,'startsAt',starts_at,
    'endsAt',ends_at,'venue',venue,'priceMinor',price_minor,'currency',currency) ORDER BY starts_at),'[]'::jsonb)
    INTO v_rows FROM public.membership_events WHERE tenant_id=p_tenant_id AND status='published' AND starts_at>=now();
  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.membership_admin_list_content(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.membership_admin_create_content(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.membership_admin_publish_content(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.membership_public_content(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.membership_admin_list_events(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.membership_admin_create_event(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.membership_admin_publish_event(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.membership_public_events(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.membership_admin_list_content(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_admin_create_content(uuid,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_admin_publish_content(uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_public_content(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_admin_list_events(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_admin_create_event(uuid,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_admin_publish_event(uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.membership_public_events(uuid) TO service_role;
