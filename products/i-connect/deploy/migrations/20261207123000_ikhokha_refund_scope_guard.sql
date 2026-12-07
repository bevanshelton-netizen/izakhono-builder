-- I-Pay: restrict refund records to verified iKhokha transactions and prevent
-- over-refunding or idempotency-key payload substitution. This records requests only;
-- it does not call iKhokha or move funds.
create or replace function public.pay_request_refund(
  p_external_reference text,
  p_amount numeric,
  p_currency text,
  p_idempotency_key text,
  p_provider text default 'ikhokha',
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tx public.pay_payment_transactions%rowtype;
  v_ref public.pay_refunds%rowtype;
  v_reserved numeric;
begin
  if lower(coalesce(trim(p_provider),'')) <> 'ikhokha' then
    raise exception 'provider_disabled_ikhokha_only';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount * 100 <> trunc(p_amount * 100) then
    raise exception 'refund_amount_must_be_positive_zar_cents';
  end if;
  if upper(coalesce(trim(p_currency),'')) <> 'ZAR' then
    raise exception 'ikhokha_refunds_zar_only';
  end if;
  if coalesce(trim(p_external_reference),'') = '' or coalesce(trim(p_idempotency_key),'') = '' then
    raise exception 'external_reference_and_idempotency_key_required';
  end if;

  select * into v_tx
  from public.pay_payment_transactions
  where external_reference = trim(p_external_reference)
    and provider_requested = 'ikhokha'
  for update;

  if not found then
    raise exception 'ikhokha_transaction_not_found';
  end if;
  if v_tx.status <> 'succeeded' or v_tx.provider_payment_id is null then
    raise exception 'only_authoritatively_succeeded_ikhokha_transactions_are_refundable';
  end if;
  if upper(v_tx.currency) <> 'ZAR' or p_currency <> upper(v_tx.currency) then
    raise exception 'refund_currency_mismatch';
  end if;

  select * into v_ref
  from public.pay_refunds
  where idempotency_key = trim(p_idempotency_key)
  limit 1;

  if found then
    if v_ref.transaction_id <> v_tx.id
       or v_ref.provider <> 'ikhokha'
       or v_ref.amount <> p_amount
       or v_ref.currency <> 'ZAR' then
      raise exception 'refund_idempotency_key_payload_mismatch';
    end if;
    return jsonb_build_object(
      'status','duplicate',
      'refund_id',v_ref.id,
      'amount',v_ref.amount,
      'currency',v_ref.currency,
      'money_movement',false
    );
  end if;

  select coalesce(sum(amount),0) into v_reserved
  from public.pay_refunds
  where transaction_id = v_tx.id
    and status in ('requested','pending','succeeded');

  if p_amount + v_reserved > v_tx.amount then
    raise exception 'refund_amount_exceeds_remaining_paid_balance';
  end if;

  insert into public.pay_refunds(
    transaction_id,provider,amount,currency,status,reason,idempotency_key
  ) values (
    v_tx.id,'ikhokha',p_amount,'ZAR','requested',
    nullif(left(coalesce(p_reason,''),1000),''),
    trim(p_idempotency_key)
  ) returning * into v_ref;

  return jsonb_build_object(
    'status','requested',
    'refund_id',v_ref.id,
    'transaction_id',v_tx.id,
    'amount',v_ref.amount,
    'currency',v_ref.currency,
    'money_movement',false
  );
end;
$function$;

revoke all on function public.pay_request_refund(text,numeric,text,text,text,text) from public,anon,authenticated;
grant execute on function public.pay_request_refund(text,numeric,text,text,text,text) to service_role;
