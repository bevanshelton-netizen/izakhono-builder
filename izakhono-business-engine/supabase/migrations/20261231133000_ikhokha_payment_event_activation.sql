-- IZAKHONO Business Engine: accept only verified central iKhokha payment events.
-- Stripe is retired. The webhook route validates the central IZAKHONO PAY
-- signature, merchant scope, provider, currency and exact invoice amount before
-- this activation function is called.

create or replace function public.activate_business_engine_payment_event(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  e record;
  o record;
  v_result jsonb;
begin
  select *
    into e
    from public.business_engine_payment_events
   where id = p_event_id
   for update;

  if not found then
    raise exception 'Payment event not found';
  end if;

  if e.status = 'processed' then
    return pg_catalog.jsonb_build_object('status', 'processed', 'event_id', e.id);
  end if;

  if e.commercial_order_id is null then
    update public.business_engine_payment_events
       set status = 'ignored', processed_at = pg_catalog.now(),
           error_message = 'No commercial order'
     where id = e.id;
    return pg_catalog.jsonb_build_object('status', 'ignored', 'reason', 'No commercial order');
  end if;

  select *
    into o
    from public.business_engine_commercial_orders
   where id = e.commercial_order_id
   for update;

  if not found then
    raise exception 'Commercial order not found';
  end if;

  if pg_catalog.lower(pg_catalog.coalesce(e.provider, '')) <> 'ikhokha'
     or pg_catalog.lower(pg_catalog.coalesce(e.event_type, '')) <> 'payment.paid' then
    update public.business_engine_payment_events
       set status = 'ignored', processed_at = pg_catalog.now(),
           error_message = 'Only verified iKhokha payment.paid events can activate orders'
     where id = e.id;
    return pg_catalog.jsonb_build_object(
      'status', 'ignored',
      'reason', 'event_not_eligible',
      'provider', e.provider,
      'event_type', e.event_type,
      'payment_event_id', e.id
    );
  end if;

  if o.status not in ('payment_pending', 'paid', 'provisioning', 'active') then
    update public.business_engine_payment_events
       set status = 'ignored', processed_at = pg_catalog.now(),
           error_message = 'Commercial order is not in a payable or already-paid state'
     where id = e.id;
    return pg_catalog.jsonb_build_object(
      'status', 'ignored',
      'reason', 'commercial_order_not_payable',
      'order_status', o.status,
      'payment_event_id', e.id
    );
  end if;

  v_result := public.activate_business_engine_paid_order(
    o.id,
    'ikhokha',
    pg_catalog.coalesce(e.provider_reference, e.event_id)
  );

  update public.business_engine_payment_events
     set status = 'processed',
         processed_at = pg_catalog.now(),
         error_message = null
   where id = e.id;

  return v_result || pg_catalog.jsonb_build_object(
    'payment_event_id', e.id,
    'status', 'processed'
  );

exception
  when others then
    update public.business_engine_payment_events
       set status = 'failed',
           error_message = sqlerrm
     where id = p_event_id;
    raise;
end;
$function$;
