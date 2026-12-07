-- Retire the legacy Stripe-era refund RPC. I-Pay refund handling is
-- iKhokha-only and must use the guarded pay_request_refund workflow.
-- This legacy function must never create refund records.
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
  raise exception 'legacy_refund_path_disabled_ikhokha_only';
end;
$function$;

revoke all on function public.pay_create_refund(text,numeric,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.pay_create_refund(text,numeric,text,text,text,text)
  to service_role;
