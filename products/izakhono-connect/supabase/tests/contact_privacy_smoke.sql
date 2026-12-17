-- Read-only smoke assertions for the live CONNECT contact-privacy schema.
DO $connect_privacy_test$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public'
    AND c.relname IN ('connect_contact_requests','connect_blocks','connect_contact_reports','connect_contact_rate_events')
    AND c.relrowsecurity;
  IF v_count <> 4 THEN RAISE EXCEPTION 'Expected RLS on all four contact privacy tables; found %', v_count; END IF;

  IF has_table_privilege('anon','public.connect_contact_requests','SELECT')
     OR has_table_privilege('authenticated','public.connect_contact_requests','SELECT')
     OR has_table_privilege('anon','public.connect_blocks','SELECT')
     OR has_table_privilege('authenticated','public.connect_blocks','SELECT')
     OR has_table_privilege('anon','public.connect_contact_reports','SELECT')
     OR has_table_privilege('authenticated','public.connect_contact_reports','SELECT')
     OR has_table_privilege('anon','public.connect_contact_rate_events','SELECT')
     OR has_table_privilege('authenticated','public.connect_contact_rate_events','SELECT') THEN
    RAISE EXCEPTION 'Contact privacy tables must not be directly readable through client roles';
  END IF;

  IF has_function_privilege('anon','public.connect_request_contact_by_email(text)','EXECUTE')
     OR has_function_privilege('anon','public.connect_list_contact_requests()','EXECUTE')
     OR has_function_privilege('anon','public.connect_respond_contact_request(uuid,text)','EXECUTE')
     OR has_function_privilege('anon','public.connect_block_user(uuid)','EXECUTE')
     OR has_function_privilege('anon','public.connect_report_user(uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'A contact-privacy RPC is executable by anon';
  END IF;

  IF NOT has_function_privilege('authenticated','public.connect_request_contact_by_email(text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.connect_list_contact_requests()','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.connect_respond_contact_request(uuid,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.connect_block_user(uuid)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.connect_report_user(uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'An authenticated contact-privacy RPC is missing its execute grant';
  END IF;

  IF has_function_privilege('anon','public.connect_find_user(text)','EXECUTE')
     OR has_function_privilege('authenticated','public.connect_find_user(text)','EXECUTE')
     OR has_function_privilege('anon','public.connect_create_direct(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.connect_create_direct(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Legacy account-discovery or immediate-chat RPC is still executable';
  END IF;

  IF has_schema_privilege('anon','connect_private','USAGE')
     OR NOT has_schema_privilege('authenticated','connect_private','USAGE')
     OR has_function_privilege('anon','connect_private.pair_blocked(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Private helper schema grants are incorrect';
  END IF;
END;
$connect_privacy_test$;

SELECT
  (SELECT count(*) FROM public.connect_profiles) AS connect_profile_count,
  (SELECT count(*) FROM public.connect_contact_requests) AS pending_or_historical_request_count,
  (SELECT count(*) FROM public.connect_blocks) AS block_count,
  (SELECT count(*) FROM public.connect_contact_reports) AS report_count;
