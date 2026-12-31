-- Harden privileged Business Engine functions against search-path shadowing.
-- All application objects referenced by these functions are schema-qualified.

alter function public.activate_business_engine_paid_order(uuid, text, text)
  set search_path = '';

alter function public.record_business_engine_payment_event(text, text, text, uuid, text, jsonb)
  set search_path = '';

alter function public.business_engine_worker_tick()
  set search_path = '';
