-- Harden the final database boundary for iKhokha webhook processing.
-- A signed callback is only a notification. Payment state changes require an
-- immutable, exact match to the stored iKhokha payment-link intent and transaction.
-- This migration does not enable live checkout or release fulfilment.

create or replace function public.pay_verify_provider_event(
  p_provider text,
  p_external_event_id text,
  p_signature_verified boolean,
  p_payload_hash text,
  p_event_type text,
  p_payment_id text,
  p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_event_id uuid;
  v_existing uuid;
  v_existing_hash text;
begin
  if p_provider is distinct from 'ikhokha' then
    return jsonb_build_object('accepted',false,'reason','provider_disabled_ikhokha_only');
  end if;
  if coalesce(trim(p_external_event_id),'')='' then
    raise exception 'external event id required';
  end if;
  if coalesce(trim(p_payload_hash),'')='' then
    raise exception 'payload hash required';
  end if;
  if coalesce(trim(p_payment_id),'')='' then
    raise exception 'payment id required';
  end if;
  if not coalesce(p_signature_verified,false) then
    return jsonb_build_object('accepted',false,'reason','signature_not_verified');
  end if;

  insert into public.pay_provider_events(
    provider,external_event_id,event_type,payment_id,
    signature_verified,payload_hash,status
  )
  values(
    'ikhokha',p_external_event_id,p_event_type,p_payment_id,
    true,p_payload_hash,'received'
  )
  on conflict (provider,external_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is not null then
    return jsonb_build_object(
      'accepted',true,'duplicate',false,'event_id',v_event_id,
      'processing',jsonb_build_object('status','awaiting_authoritative_reconciliation')
    );
  end if;

  select id,payload_hash
    into v_existing,v_existing_hash
    from public.pay_provider_events
   where provider='ikhokha'
     and external_event_id=p_external_event_id
   for update;

  if v_existing is null then
    raise exception 'provider_event_conflict_retry';
  end if;
  if coalesce(v_existing_hash,'') <> p_payload_hash then
    return jsonb_build_object(
      'accepted',false,'reason','event_payload_conflict','event_id',v_existing
    );
  end if;

  return jsonb_build_object(
    'accepted',true,'duplicate',true,'event_id',v_existing,
    'processing',jsonb_build_object('status','awaiting_authoritative_reconciliation')
  );
end;
$function$;

create or replace function public.pay_process_verified_provider_event(
  p_event_id uuid,
  p_external_reference text,
  p_provider_status text,
  p_provider_payment_id text,
  p_response_code text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_event public.pay_provider_events%rowtype;
  v_tx public.pay_payment_transactions%rowtype;
  v_intent public.pay_ikhokha_payment_link_intents%rowtype;
  v_incoming_status text;
  v_final_status text;
  v_final_provider_status text;
  v_regression_ignored boolean := false;
begin
  select * into v_event
    from public.pay_provider_events
   where id=p_event_id
   for update;

  if not found then
    raise exception 'provider event not found';
  end if;
  if not coalesce(v_event.signature_verified,false) then
    return jsonb_build_object('status','rejected','reason','signature_not_verified','event_id',p_event_id);
  end if;
  if v_event.provider <> 'ikhokha' then
    return jsonb_build_object('status','rejected','reason','provider_disabled_ikhokha_only','event_id',p_event_id);
  end if;
  if v_event.status='processed' then
    return jsonb_build_object('status','already_processed','event_id',p_event_id);
  end if;
  if coalesce(trim(p_external_reference),'')='' or
     coalesce(trim(p_provider_payment_id),'')='' or
     v_event.payment_id is distinct from p_provider_payment_id then
    return jsonb_build_object('status','manual_review','reason','provider_event_payment_reference_mismatch','event_id',p_event_id,'fulfilment_released',false);
  end if;

  select * into v_tx
    from public.pay_payment_transactions
   where external_reference=p_external_reference
   for update;

  if not found then
    update public.pay_provider_events
       set status='unmatched',processed_at=null
     where id=p_event_id;
    return jsonb_build_object('status','unmatched','reason','payment_transaction_not_found','event_id',p_event_id,'fulfilment_released',false);
  end if;

  if v_tx.provider_requested is distinct from 'ikhokha' or
     upper(v_tx.currency) <> 'ZAR' or
     v_tx.provider_payment_id is distinct from p_provider_payment_id then
    return jsonb_build_object('status','manual_review','reason','payment_transaction_provider_or_identifier_mismatch','event_id',p_event_id,'fulfilment_released',false);
  end if;

  select * into v_intent
    from public.pay_ikhokha_payment_link_intents
   where transaction_id=v_tx.id
   for update;

  if not found or
     v_intent.state <> 'created' or
     v_intent.external_transaction_id is distinct from p_external_reference or
     v_intent.paylink_id is distinct from p_provider_payment_id or
     v_intent.provider_connection_id is distinct from v_tx.provider_connection_id or
     v_intent.currency <> 'ZAR' or
     v_intent.amount_minor <> round(v_tx.amount * 100)::bigint then
    return jsonb_build_object('status','manual_review','reason','immutable_payment_intent_mismatch','event_id',p_event_id,'fulfilment_released',false);
  end if;

  if upper(coalesce(p_provider_status,'')) in ('SUCCESS','PAID','COMPLETED','SUCCEEDED') then
    v_incoming_status := 'succeeded';
  elsif upper(coalesce(p_provider_status,'')) in ('FAILED','FAILURE','CANCELLED','CANCELED','EXPIRED') then
    v_incoming_status := 'failed';
  else
    return jsonb_build_object('status','manual_review','reason','provider_status_not_final','event_id',p_event_id,'fulfilment_released',false);
  end if;

  v_final_status := v_incoming_status;
  v_final_provider_status := p_provider_status;

  -- A later failure/pending notification must never downgrade a successful payment.
  if lower(v_tx.status) in ('succeeded','paid') and v_incoming_status <> 'succeeded' then
    v_final_status := v_tx.status;
    v_final_provider_status := coalesce(v_tx.provider_status,v_tx.status);
    v_regression_ignored := true;
  end if;

  update public.pay_payment_transactions
     set provider_status=v_final_provider_status,
         status=v_final_status,
         updated_at=now()
   where id=v_tx.id;

  update public.pay_provider_events
     set status='processed',processed_at=now()
   where id=p_event_id;

  return jsonb_build_object(
    'status','processed',
    'event_id',p_event_id,
    'transaction_id',v_tx.id,
    'payment_status',v_final_status,
    'status_regression_ignored',v_regression_ignored,
    'fulfilment_released',false
  );
end;
$function$;

-- Retire the old generic processor: it did not require an immutable iKhokha
-- payment-link intent and could activate downstream onboarding.
revoke all on function public.pay_process_verified_provider_event(uuid)
  from public,anon,authenticated,service_role;

revoke all on function public.pay_verify_provider_event(text,text,boolean,text,text,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.pay_verify_provider_event(text,text,boolean,text,text,text,jsonb)
  to service_role;

revoke all on function public.pay_process_verified_provider_event(uuid,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.pay_process_verified_provider_event(uuid,text,text,text,text)
  to service_role;
