-- I-CONNECT / IZA-PAY activation gate recursion and provider binding fix.
-- The activation gate validates payment/provider readiness only. It must never call
-- customer onboarding; onboarding calls this gate, so doing so creates recursion.
-- Fail closed when a transaction is not bound to a configured provider connection.

create or replace function public.pay_fortress_activation_gate(p_transaction_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_tx public.pay_payment_transactions%rowtype;
  v_provider text;
  v_live jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'service_role_required';
  end if;

  select *
    into v_tx
    from public.pay_payment_transactions
   where id = p_transaction_id
   for update;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'transaction_not_found');
  end if;

  if lower(coalesce(v_tx.status,'')) not in ('paid','succeeded','success','completed') then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'payment_not_confirmed',
      'status', v_tx.status
    );
  end if;

  if v_tx.provider_connection_id is null then
    return jsonb_build_object('allowed', false, 'reason', 'provider_connection_missing');
  end if;

  select lower(pc.provider)
    into v_provider
    from public.pay_provider_connections pc
   where pc.id = v_tx.provider_connection_id;

  if not found or coalesce(v_provider,'') = '' then
    return jsonb_build_object('allowed', false, 'reason', 'provider_connection_not_found');
  end if;

  -- Never substitute a default provider (for example Stripe) for an unbound
  -- transaction. Read the activation decision for the transaction's actual provider.
  select public.pay_live_activation_status(v_provider)
    into v_live;

  if coalesce((v_live->>'live_enabled')::boolean, false) = false then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'live_provider_gate_disabled',
      'provider', v_provider,
      'gate_decision', coalesce(v_live->>'gate_decision','NO_GO')
    );
  end if;

  if coalesce(v_live->>'gate_decision','NO_GO') <> 'GO' then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'live_provider_gate_not_go',
      'provider', v_provider,
      'gate_decision', coalesce(v_live->>'gate_decision','NO_GO')
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'reason', 'fortress_payment_gate_passed',
    'transaction_id', p_transaction_id,
    'provider', v_provider,
    'provider_gate', v_live
  );
end;
$function$;

revoke all on function public.pay_fortress_activation_gate(uuid) from public, anon, authenticated;
grant execute on function public.pay_fortress_activation_gate(uuid) to service_role;

comment on function public.pay_fortress_activation_gate(uuid) is
  'Service-role-only, fail-closed payment activation gate. Validates payment and bound provider readiness; does not provision or call onboarding.';
