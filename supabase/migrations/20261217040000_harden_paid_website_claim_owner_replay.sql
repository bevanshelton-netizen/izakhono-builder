-- Reapply the complete hardened claim contract and make owner replay NULL-safe.
CREATE OR REPLACE FUNCTION public.claim_paid_website_order(
 p_external_transaction_id text,p_business_name text,p_slug text DEFAULT NULL,
 p_industry text DEFAULT 'general',p_theme text DEFAULT 'bold',p_phone text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
 v_user_id uuid := auth.uid(); v_user_email text;
 v_order public.izakhono_cash_orders%rowtype;
 v_job public.izakhono_provisioning_jobs%rowtype;
 v_site public.sites%rowtype; v_slug text; v_package text;
BEGIN
 IF v_user_id IS NULL THEN RAISE EXCEPTION 'AUTHENTICATION_REQUIRED'; END IF;
 SELECT lower(trim(email)) INTO v_user_email FROM auth.users WHERE id=v_user_id AND email_confirmed_at IS NOT NULL;
 IF v_user_email IS NULL THEN RAISE EXCEPTION 'CONFIRMED_EMAIL_REQUIRED'; END IF;
 IF p_external_transaction_id IS NULL OR length(trim(p_external_transaction_id)) NOT BETWEEN 8 AND 180 THEN RAISE EXCEPTION 'INVALID_ORDER_REFERENCE'; END IF;
 IF p_business_name IS NULL OR length(trim(p_business_name)) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'INVALID_BUSINESS_NAME'; END IF;
 IF p_theme IS NULL OR p_theme NOT IN ('bold','classic','minimal') THEN RAISE EXCEPTION 'INVALID_THEME'; END IF;
 IF p_industry IS NULL OR length(trim(p_industry)) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'INVALID_INDUSTRY'; END IF;
 IF p_phone IS NOT NULL AND length(trim(p_phone)) > 32 THEN RAISE EXCEPTION 'INVALID_PHONE'; END IF;
 SELECT * INTO v_order FROM public.izakhono_cash_orders WHERE external_transaction_id=trim(p_external_transaction_id) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAID_ORDER_NOT_FOUND'; END IF;
 IF v_order.status IS DISTINCT FROM 'paid' OR v_order.paid_at IS NULL OR v_order.payment_provider IS DISTINCT FROM 'ikhokha'
 OR v_order.provider_transaction_id IS NULL OR lower(trim(coalesce(v_order.customer_email,''))) <> v_user_email
 OR v_order.product_code IS NULL
 OR v_order.product_code NOT IN ('digital-meishi','business-website-starter')
 OR v_order.amount_cents IS DISTINCT FROM (CASE v_order.product_code WHEN 'digital-meishi' THEN 49900 WHEN 'business-website-starter' THEN 149900 END)
 OR v_order.currency IS DISTINCT FROM 'ZAR'
 OR v_order.metadata->'provisioning'->>'payment_verified' IS DISTINCT FROM 'true'
 OR v_order.metadata->'provisioning'->>'state' IS DISTINCT FROM 'queued'
 OR v_order.metadata->'provisioning'->>'offer' <> v_order.product_code
 OR v_order.metadata->'provisioning'->>'offer' IS DISTINCT FROM v_order.product_code
 OR v_order.metadata->'provisioning'->>'external_transaction_id' IS DISTINCT FROM v_order.external_transaction_id
 THEN RAISE EXCEPTION 'ORDER_NOT_ELIGIBLE_FOR_CLAIM'; END IF;
 SELECT * INTO v_job FROM public.izakhono_provisioning_jobs WHERE order_id=v_order.id AND external_transaction_id=v_order.external_transaction_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PROVISIONING_JOB_NOT_FOUND'; END IF;
 IF v_job.offer_code IS DISTINCT FROM v_order.product_code THEN RAISE EXCEPTION 'OFFER_MISMATCH'; END IF;
 IF v_job.site_id IS NOT NULL THEN
  IF v_job.owner_id IS DISTINCT FROM v_user_id THEN RAISE EXCEPTION 'ORDER_ALREADY_CLAIMED'; END IF;
  IF v_job.tenant_id IS NULL THEN RAISE EXCEPTION 'HOST_TENANT_BINDING_MISSING'; END IF;
  RETURN jsonb_build_object('ok',true,'idempotent',true,'order_id',v_order.id,'site_id',v_job.site_id,'tenant_id',v_job.tenant_id,'status',v_job.status);
 END IF;
 IF v_job.status IS DISTINCT FROM 'queued' OR v_job.owner_id IS NOT NULL THEN RAISE EXCEPTION 'ORDER_NOT_CLAIMABLE'; END IF;
 v_slug := lower(trim(coalesce(nullif(p_slug,''),regexp_replace(trim(p_business_name),'[^a-zA-Z0-9]+','-','g'))));
 v_slug := trim(both '-' from v_slug);
 IF v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' OR length(v_slug)>80 THEN RAISE EXCEPTION 'INVALID_SITE_SLUG'; END IF;
 v_package := CASE v_order.product_code WHEN 'digital-meishi' THEN 'start' WHEN 'business-website-starter' THEN 'business' END;
 INSERT INTO public.sites(owner_id,name,slug,industry,theme,package,status,contact,brief,generation_mode)
 VALUES(v_user_id,trim(p_business_name),v_slug,lower(trim(p_industry)),p_theme,v_package,'draft',
 jsonb_strip_nulls(jsonb_build_object('email',v_user_email,'phone',nullif(trim(coalesce(p_phone,'')),''))),
 jsonb_build_object('source','paid_cash_order','offer_code',v_order.product_code,'setup_status','received'),'manual')
 RETURNING * INTO v_site;
 -- The AFTER INSERT trigger updates the sites row separately; re-read its committed-in-transaction values.
 SELECT * INTO v_site FROM public.sites WHERE id=v_site.id;
 IF v_site.host_tenant_id IS NULL OR v_site.host_provisioner_job_id IS NULL
 OR v_site.host_provisioning_status IS NULL
 OR v_site.host_provisioning_status NOT IN ('queued','running') THEN RAISE EXCEPTION 'HOST_TENANT_SETUP_FAILED'; END IF;
 UPDATE public.izakhono_provisioning_jobs SET owner_id=v_user_id,site_id=v_site.id,tenant_id=v_site.host_tenant_id,
 customer_setup=jsonb_build_object('business_name',trim(p_business_name),'slug',v_slug,'industry',lower(trim(p_industry)),
 'theme',p_theme,'verified_email',v_user_email,'phone',nullif(trim(coalesce(p_phone,'')),'')),
 status='processing',current_step='customer_setup_complete',claimed_at=now(),updated_at=now() WHERE id=v_job.id;
 RETURN jsonb_build_object('ok',true,'idempotent',false,'order_id',v_order.id,'site_id',v_site.id,
 'tenant_id',v_site.host_tenant_id,'host_provisioner_job_id',v_site.host_provisioner_job_id,
 'status','processing','next_step','tenant_prepare');
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_paid_website_order(text,text,text,text,text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.claim_paid_website_order(text,text,text,text,text,text) TO authenticated;
