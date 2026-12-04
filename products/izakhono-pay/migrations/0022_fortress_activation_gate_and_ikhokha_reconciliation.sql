-- IZA-PAY / I-CONNECT activation hardening
-- The Fortress gate is a pure decision function. It must never call onboarding;
-- onboarding calls the gate, so doing so here would recurse indefinitely.

CREATE OR REPLACE FUNCTION public.pay_ikhokha_readiness()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_connection record;
  v_merchant record;
  v_webhook_exists boolean := false;
  v_checkout_capability boolean := false;
  v_ready boolean := false;
  v_live jsonb;
  v_live jsonb;
BEGIN
  SELECT ma.id, ma.merchant_id, ma.status
    INTO v_merchant
  FROM public.pay_merchant_accounts ma
  JOIN public.ic_organizations o ON o.id = ma.merchant_id
  WHERE o.slug = 'izakhono'
  ORDER BY ma.created_at DESC
  LIMIT 1;

  SELECT pc.id, pc.status, pc.provider, pc.external_account_ref, pc.capabilities
    INTO v_connection
  FROM public.pay_provider_connections pc
  WHERE pc.provider = 'ikhokha'
    AND (v_merchant.id IS NULL OR pc.merchant_account_id = v_merchant.id)
  ORDER BY pc.created_at DESC
  LIMIT 1;

  SELECT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'pay_verify_provider_event'
  ) INTO v_webhook_exists;

  v_checkout_capability := COALESCE((v_connection.capabilities->>'checkout')::boolean, false);
  SELECT public.pay_live_activation_status('ikhokha') INTO v_live;
  v_ready := COALESCE(v_merchant.status = 'active', false)
             AND COALESCE(v_connection.status IN ('ready','active'), false)
             AND COALESCE(NULLIF(BTRIM(v_connection.external_account_ref), '') IS NOT NULL, false)
             AND v_checkout_capability
             AND v_webhook_exists;

  RETURN jsonb_build_object(
    'provider', 'ikhokha',
    'merchant_account', jsonb_build_object(
      'configured', v_merchant.id IS NOT NULL,
      'status', v_merchant.status
    ),
    'provider_connection', jsonb_build_object(
      'configured', v_connection.id IS NOT NULL,
      'status', v_connection.status,
      'provider_account_bound', NULLIF(BTRIM(v_connection.external_account_ref), '') IS NOT NULL,
      'checkout_capability_confirmed', v_checkout_capability
    ),
    'webhook_verification_contract', jsonb_build_object('configured', v_webhook_exists),
    'provider_connection_ready', v_ready,
    'live_gate', v_live,
    'mode', CASE WHEN v_ready THEN 'provider_connection_ready' ELSE 'configuration_required' END
  );
END;
$function$;

-- This gate only checks the conditions. It does not activate or provision anything.
CREATE OR REPLACE FUNCTION public.pay_fortress_activation_gate(p_transaction_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tx public.pay_payment_transactions%ROWTYPE;
  v_connection public.pay_provider_connections%ROWTYPE;
  v_live jsonb;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role_required';
  END IF;

  SELECT * INTO v_tx
  FROM public.pay_payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'transaction_not_found');
  END IF;

  IF LOWER(COALESCE(v_tx.status, '')) NOT IN ('paid','succeeded','success','completed') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'payment_not_confirmed', 'status', v_tx.status);
  END IF;

  IF v_tx.provider_connection_id IS NULL OR v_tx.merchant_account_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'provider_connection_missing');
  END IF;

  SELECT * INTO v_connection
  FROM public.pay_provider_connections
  WHERE id = v_tx.provider_connection_id
    AND merchant_account_id = v_tx.merchant_account_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'provider_connection_not_bound_to_merchant');
  END IF;

  IF LOWER(COALESCE(v_connection.provider, '')) IS DISTINCT FROM LOWER(COALESCE(v_tx.provider_requested, '')) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'provider_connection_mismatch');
  END IF;

  IF v_connection.status NOT IN ('ready','active') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'provider_connection_not_ready', 'connection_status', v_connection.status);
  END IF;

  IF NULLIF(BTRIM(v_connection.external_account_ref), '') IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'provider_account_not_bound');
  END IF;

  IF COALESCE((v_connection.capabilities->>'checkout')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'provider_checkout_capability_not_confirmed');
  END IF;

  SELECT public.pay_live_activation_status(v_connection.provider) INTO v_live;

  IF COALESCE((v_live->>'live_enabled')::boolean, false) = false THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'live_provider_gate_disabled', 'provider_gate', v_live);
  END IF;

  IF COALESCE(v_live->>'gate_decision', 'NO_GO') <> 'GO' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'live_provider_gate_not_go', 'provider_gate', v_live);
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'reason', 'fortress_payment_gate_passed',
    'transaction_id', p_transaction_id,
    'provider', v_connection.provider,
    'provider_connection_id', v_connection.id,
    'provider_gate', v_live
  );
END;
$function$;

-- iKhokha may only be processed through the authoritative-status overload.
-- The generic one-argument processor must not turn a signed notification into a paid transaction.
CREATE OR REPLACE FUNCTION public.pay_process_verified_provider_event(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_event public.pay_provider_events%ROWTYPE;
  v_tx public.pay_payment_transactions%ROWTYPE;
  v_activation jsonb;
  v_status text;
BEGIN
  SELECT * INTO v_event
  FROM public.pay_provider_events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'provider event not found'; END IF;
  IF NOT COALESCE(v_event.signature_verified, false) THEN
    RETURN jsonb_build_object('status','rejected','reason','signature_not_verified','event_id',p_event_id);
  END IF;
  IF v_event.status = 'processed' THEN
    RETURN jsonb_build_object('status','already_processed','event_id',p_event_id);
  END IF;
  IF v_event.provider = 'ikhokha' THEN
    RETURN jsonb_build_object('status','rejected','reason','ikhokha_requires_authoritative_status_reconciliation','event_id',p_event_id);
  END IF;
  IF COALESCE(v_event.payment_id, '') = '' THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','unmatched','reason','payment_id_missing','event_id',p_event_id);
  END IF;

  SELECT * INTO v_tx
  FROM public.pay_payment_transactions
  WHERE provider_payment_id = v_event.payment_id
     OR external_reference = v_event.payment_id
  ORDER BY CASE WHEN provider_payment_id = v_event.payment_id THEN 0 ELSE 1 END, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','unmatched','reason','payment_transaction_not_found','event_id',p_event_id);
  END IF;

  v_status := CASE
    WHEN LOWER(COALESCE(v_event.event_type,'')) LIKE '%paid%' THEN 'paid'
    WHEN LOWER(COALESCE(v_event.event_type,'')) LIKE '%success%' THEN 'paid'
    WHEN LOWER(COALESCE(v_event.event_type,'')) LIKE '%complete%' THEN 'paid'
    WHEN LOWER(COALESCE(v_event.event_type,'')) LIKE '%fail%' THEN 'failed'
    WHEN LOWER(COALESCE(v_event.event_type,'')) LIKE '%cancel%' THEN 'failed'
    WHEN LOWER(COALESCE(v_event.event_type,'')) LIKE '%expir%' THEN 'failed'
    ELSE CASE WHEN LOWER(COALESCE(v_tx.provider_status,'')) IN ('paid','succeeded','success','completed') THEN 'paid' ELSE v_tx.status END
  END;

  IF v_status = 'paid' THEN
    UPDATE public.pay_payment_transactions
      SET provider_payment_id = COALESCE(provider_payment_id, v_event.payment_id),
          provider_status = COALESCE(provider_status, v_event.event_type),
          status = 'paid',
          updated_at = now()
    WHERE id = v_tx.id;
    BEGIN
      v_activation := public.ic_confirm_customer_onboarding(v_tx.id);
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.pay_provider_events SET status='activation_error', processed_at=NULL WHERE id=p_event_id;
      RETURN jsonb_build_object('status','activation_error','event_id',p_event_id,'transaction_id',v_tx.id,'reason','customer_onboarding_activation_failed');
    END;
  ELSIF v_status IN ('failed','pending') THEN
    UPDATE public.pay_payment_transactions
      SET status=v_status, provider_status=COALESCE(provider_status,v_event.event_type), updated_at=now()
    WHERE id=v_tx.id;
    v_activation := jsonb_build_object('status','not_activated','payment_status',v_status);
  ELSE
    v_activation := jsonb_build_object('status','not_activated','payment_status',v_status);
  END IF;

  UPDATE public.pay_provider_events SET status='processed', processed_at=now() WHERE id=p_event_id;
  RETURN jsonb_build_object('status','processed','event_id',p_event_id,'transaction_id',v_tx.id,'payment_status',v_status,'activation',COALESCE(v_activation,'{}'::jsonb));
END;
$function$;

-- Authoritative iKhokha status has already been checked by the webhook adapter.
-- This database boundary independently binds the event, transaction and immutable payment-link intent.
CREATE OR REPLACE FUNCTION public.pay_process_verified_provider_event(
  p_event_id uuid,
  p_external_reference text,
  p_provider_status text,
  p_provider_payment_id text,
  p_response_code text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_event public.pay_provider_events%ROWTYPE;
  v_tx public.pay_payment_transactions%ROWTYPE;
  v_intent public.pay_ikhokha_payment_link_intents%ROWTYPE;
  v_status text;
  v_activation jsonb;
  v_gate jsonb;
  v_has_onboarding boolean := false;
BEGIN
  SELECT * INTO v_event
  FROM public.pay_provider_events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'provider event not found'; END IF;
  IF NOT COALESCE(v_event.signature_verified, false) THEN
    RETURN jsonb_build_object('status','rejected','reason','signature_not_verified','event_id',p_event_id);
  END IF;
  IF v_event.status = 'processed' THEN
    RETURN jsonb_build_object('status','already_processed','event_id',p_event_id);
  END IF;
  IF v_event.provider <> 'ikhokha' THEN
    RETURN jsonb_build_object('status','rejected','reason','provider_mismatch','event_id',p_event_id);
  END IF;
  IF NULLIF(BTRIM(p_external_reference), '') IS NULL OR NULLIF(BTRIM(p_provider_payment_id), '') IS NULL THEN
    RETURN jsonb_build_object('status','rejected','reason','provider_reference_missing','event_id',p_event_id);
  END IF;
  IF COALESCE(v_event.payment_id, '') <> BTRIM(p_provider_payment_id) THEN
    RETURN jsonb_build_object('status','rejected','reason','provider_payment_id_mismatch','event_id',p_event_id);
  END IF;

  SELECT * INTO v_tx
  FROM public.pay_payment_transactions
  WHERE external_reference = BTRIM(p_external_reference)
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','unmatched','reason','payment_transaction_not_found','event_id',p_event_id);
  END IF;

  IF v_tx.provider_requested <> 'ikhokha' OR v_tx.provider_connection_id IS NULL THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','unmatched','reason','ikhokha_transaction_connection_missing','event_id',p_event_id,'transaction_id',v_tx.id);
  END IF;

  IF v_tx.provider_payment_id IS NOT NULL AND v_tx.provider_payment_id <> BTRIM(p_provider_payment_id) THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','unmatched','reason','transaction_paylink_conflict','event_id',p_event_id,'transaction_id',v_tx.id);
  END IF;

  SELECT * INTO v_intent
  FROM public.pay_ikhokha_payment_link_intents
  WHERE transaction_id = v_tx.id
    AND provider_connection_id = v_tx.provider_connection_id
    AND external_transaction_id = BTRIM(p_external_reference)
    AND paylink_id = BTRIM(p_provider_payment_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','unmatched','reason','immutable_payment_link_intent_not_found','event_id',p_event_id,'transaction_id',v_tx.id);
  END IF;

  IF v_intent.state <> 'created'
     OR v_intent.currency <> 'ZAR'
     OR v_tx.currency <> 'ZAR'
     OR v_intent.amount_minor <> ROUND(v_tx.amount * 100)::bigint THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','unmatched','reason','immutable_payment_intent_mismatch','event_id',p_event_id,'transaction_id',v_tx.id);
  END IF;

  IF LOWER(COALESCE(v_tx.status,'')) NOT IN ('created','pending','succeeded','failed') THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','manual_review','reason','transaction_status_not_reconcilable','event_id',p_event_id,'transaction_id',v_tx.id);
  END IF;

  v_status := CASE
    WHEN UPPER(COALESCE(p_provider_status,'')) IN ('SUCCESS','PAID','COMPLETED','SUCCEEDED') THEN 'succeeded'
    WHEN UPPER(COALESCE(p_provider_status,'')) IN ('FAILED','FAILURE','CANCELLED','CANCELED','EXPIRED') THEN 'failed'
    ELSE 'pending'
  END;

  IF v_status = 'pending' THEN
    RETURN jsonb_build_object('status','awaiting_authoritative_reconciliation','event_id',p_event_id,'transaction_id',v_tx.id);
  END IF;

  IF LOWER(COALESCE(v_tx.status,'')) = 'succeeded' AND v_status = 'failed' THEN
    UPDATE public.pay_provider_events SET status='unmatched', processed_at=now() WHERE id=p_event_id;
    RETURN jsonb_build_object('status','manual_review','reason','paid_transaction_status_downgrade_blocked','event_id',p_event_id,'transaction_id',v_tx.id);
  END IF;

  UPDATE public.pay_payment_transactions
    SET provider_payment_id = BTRIM(p_provider_payment_id),
        provider_status = UPPER(BTRIM(p_provider_status)),
        status = v_status,
        updated_at = now()
  WHERE id = v_tx.id;

  IF v_status = 'succeeded' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.ic_customer_onboarding WHERE transaction_id = v_tx.id
    ) INTO v_has_onboarding;

    IF v_has_onboarding THEN
      v_gate := public.pay_fortress_activation_gate(v_tx.id);
      IF COALESCE((v_gate->>'allowed')::boolean, false) THEN
        BEGIN
          v_activation := public.ic_confirm_customer_onboarding(v_tx.id);
        EXCEPTION WHEN OTHERS THEN
          v_activation := jsonb_build_object('status','activation_error','reason','customer_onboarding_activation_failed');
        END;
      ELSE
        v_activation := jsonb_build_object(
          'status','blocked',
          'reason',COALESCE(v_gate->>'reason','activation_gate_blocked'),
          'provider_gate',v_gate->'provider_gate'
        );
      END IF;
    ELSE
      v_activation := jsonb_build_object('status','not_applicable');
    END IF;
  ELSE
    v_activation := jsonb_build_object('status','not_applicable','payment_status',v_status);
  END IF;

  UPDATE public.pay_provider_events
    SET status='processed', processed_at=now()
  WHERE id=p_event_id;

  RETURN jsonb_build_object(
    'status','processed',
    'event_id',p_event_id,
    'transaction_id',v_tx.id,
    'payment_status',v_status,
    'activation',COALESCE(v_activation,'{}'::jsonb),
    'response_code',p_response_code,
    'settlement_reconciliation','pending_provider_settlement_statement',
    'fulfilment_released',false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pay_ikhokha_readiness() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_ikhokha_readiness() TO service_role;

REVOKE ALL ON FUNCTION public.pay_fortress_activation_gate(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_fortress_activation_gate(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.pay_process_verified_provider_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_process_verified_provider_event(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.pay_process_verified_provider_event(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_process_verified_provider_event(uuid,text,text,text,text) TO service_role;

DO $verification$
DECLARE
  v_gate_definition text;
BEGIN
  v_gate_definition := pg_get_functiondef('public.pay_fortress_activation_gate(uuid)'::regprocedure);
  IF POSITION('ic_confirm_customer_onboarding' IN v_gate_definition) > 0 THEN
    RAISE EXCEPTION 'Fortress activation gate must not call onboarding (recursive activation loop)';
  END IF;
END;
$verification$;
