-- Repair payment-to-provisioning trigger for the actual cash-order source table.
-- public.izakhono_cash_orders has no fulfilment_status column.
create or replace function public.queue_paid_izakhono_provisioning()
returns trigger
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
begin
  if new.status = 'paid'
     and old.status is distinct from new.status then
    insert into public.izakhono_provisioning_jobs(
      order_id, external_transaction_id, offer_code, manifest
    )
    values (
      new.id,
      new.external_transaction_id,
      coalesce(new.metadata->'provisioning'->>'offer', new.product_code, 'unknown'),
      coalesce(new.metadata->'provisioning', '{}'::jsonb)
    )
    on conflict (external_transaction_id) do nothing;
  end if;
  return new;
end;
$function$;

revoke all on function public.queue_paid_izakhono_provisioning() from public, anon, authenticated;
