-- Never imply a processor handled a transaction when no provider connection is recorded.
-- Preserve merchant scoping and the existing bounded page-size behaviour.
create or replace function public.pay_merchant_transactions(
  p_merchant_account_id uuid,
  p_limit integer default 25
)
returns jsonb
language sql
security definer
set search_path to 'public'
as $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'external_reference', external_reference,
        'amount', amount,
        'currency', currency,
        'status', status,
        'provider', coalesce(
          (select pc.provider
             from public.pay_provider_connections pc
            where pc.id = t.provider_connection_id),
          'unassigned'
        ),
        'provider_payment_id', provider_payment_id,
        'fee_amount', fee_amount,
        'net_amount', net_amount,
        'created_at', created_at
      )
      order by created_at desc
    ),
    '[]'::jsonb
  )
  from (
    select *
      from public.pay_payment_transactions
     where merchant_account_id = p_merchant_account_id
     order by created_at desc
     limit greatest(1, least(coalesce(p_limit, 25), 100))
  ) t;
$function$;
