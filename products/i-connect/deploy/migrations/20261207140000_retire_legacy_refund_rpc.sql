-- Retire the legacy Stripe-era refund RPC. Keep the historical function
-- signature for compatibility, but permit only iKhokha and delegate all checks
-- to the guarded pay_request_refund implementation.
create or replace function public.pay_create_refund(
  p_external_reference text,
  p_amount numeric,
  p_currency text,
  p_idempotency_key text,
  p_provider text default 'stripe',
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if lower(coalesce(trim(p_provider),'')) <> 'ikhokha' then
    raise exception 'legacy_refund_provider_disabled_ikhokha_only';
  end if;

  return public.pay_request_refund(
    p_external_reference,
    p_amount,
    p_currency,
    p_idempotency_key,
    'ikhokha',
    p_reason
  );
end;
$function$;

revoke all on function public.pay_create_refund(text,numeric,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.pay_create_refund(text,numeric,text,text,text,text)
  to service_role;
