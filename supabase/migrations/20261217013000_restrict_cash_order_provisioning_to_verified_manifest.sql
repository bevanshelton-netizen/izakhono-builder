-- Tighten cash-order provisioning intake: only explicitly verified auto-provision
-- manifests are eligible. Ordinary paid products must not enter the hosting queue.
create or replace function public.queue_paid_izakhono_provisioning()
returns trigger
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
begin
  if new.status = 'paid'
     and old.status is distinct from new.status
     and jsonb_typeof(new.metadata->'provisioning') = 'object'
     and new.metadata->'provisioning'->>'payment_verified' = 'true'
     and new.metadata->'provisioning'->>'state' = 'queued' then
    insert into public.izakhono_provisioning_jobs(
      order_id, external_transaction_id, offer_code, manifest
    )
    values (
      new.id,
      new.external_transaction_id,
      coalesce(new.metadata->'provisioning'->>'offer', new.product_code, 'unknown'),
      new.metadata->'provisioning'
    )
    on conflict (external_transaction_id) do nothing;
  end if;
  return new;
end;
$function$;

revoke all on function public.queue_paid_izakhono_provisioning() from public, anon, authenticated;
