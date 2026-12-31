-- Run against a disposable/test database or in a transaction-capable SQL editor.
-- Every synthetic row is rolled back by the deliberate exception at the end.
DO $test$
DECLARE
  v_order_ikhokha uuid;
  v_event_ikhokha uuid;
  v_order_stripe uuid;
  v_event_stripe uuid;
  v_order_cancelled uuid;
  v_event_cancelled uuid;
  v_result jsonb;
  v_status text;
BEGIN
  BEGIN
    INSERT INTO public.business_engine_commercial_orders
      (plan,business_name,business_email,status,setup_amount_zar,monthly_amount_zar)
    VALUES ('START','Rollback test iKhokha','rollback-ikhokha@example.invalid','paid',100,10)
    RETURNING id INTO v_order_ikhokha;

    INSERT INTO public.business_engine_payment_events
      (provider,event_id,event_type,commercial_order_id,provider_reference,payload)
    VALUES ('ikhokha','rollback-test-'||gen_random_uuid()::text,'payment.paid',v_order_ikhokha,'PAYLINK-ROLLBACK-TEST','{}'::jsonb)
    RETURNING id INTO v_event_ikhokha;

    SELECT public.activate_business_engine_payment_event(v_event_ikhokha) INTO v_result;
    IF v_result->>'status' <> 'processed' THEN
      RAISE EXCEPTION 'iKhokha payment.paid event was not processed: %', v_result;
    END IF;
    SELECT status INTO v_status FROM public.business_engine_payment_events WHERE id=v_event_ikhokha;
    IF v_status <> 'processed' THEN RAISE EXCEPTION 'iKhokha event status mismatch: %',v_status; END IF;

    SELECT public.activate_business_engine_payment_event(v_event_ikhokha) INTO v_result;
    IF v_result->>'status' <> 'processed' THEN
      RAISE EXCEPTION 'duplicate iKhokha event was not idempotent: %',v_result;
    END IF;

    INSERT INTO public.business_engine_commercial_orders
      (plan,business_name,business_email,status,setup_amount_zar,monthly_amount_zar)
    VALUES ('START','Rollback test retired provider','rollback-retired@example.invalid','payment_pending',100,10)
    RETURNING id INTO v_order_stripe;

    INSERT INTO public.business_engine_payment_events
      (provider,event_id,event_type,commercial_order_id,provider_reference,payload)
    VALUES ('stripe','rollback-test-'||gen_random_uuid()::text,'payment_intent.succeeded',v_order_stripe,'STRIPE-ROLLBACK-TEST','{}'::jsonb)
    RETURNING id INTO v_event_stripe;

    SELECT public.activate_business_engine_payment_event(v_event_stripe) INTO v_result;
    IF v_result->>'status' <> 'ignored' THEN
      RAISE EXCEPTION 'retired provider event was not ignored: %',v_result;
    END IF;

    INSERT INTO public.business_engine_commercial_orders
      (plan,business_name,business_email,status,setup_amount_zar,monthly_amount_zar)
    VALUES ('START','Rollback test cancelled order','rollback-cancelled@example.invalid','cancelled',100,10)
    RETURNING id INTO v_order_cancelled;

    INSERT INTO public.business_engine_payment_events
      (provider,event_id,event_type,commercial_order_id,provider_reference,payload)
    VALUES ('ikhokha','rollback-test-'||gen_random_uuid()::text,'payment.paid',v_order_cancelled,'PAYLINK-CANCELLED-TEST','{}'::jsonb)
    RETURNING id INTO v_event_cancelled;

    SELECT public.activate_business_engine_payment_event(v_event_cancelled) INTO v_result;
    IF v_result->>'status' <> 'ignored' OR v_result->>'reason' <> 'commercial_order_not_payable' THEN
      RAISE EXCEPTION 'cancelled order was not blocked: %',v_result;
    END IF;

    RAISE EXCEPTION '__ROLLBACK_TEST__';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = '__ROLLBACK_TEST__' THEN
      RAISE NOTICE 'PASS: iKhokha event activation, duplicate idempotency, retired-provider rejection and cancelled-order guard.';
    ELSE
      RAISE;
    END IF;
  END;
END
$test$;
