-- iKhokha is the sole approved external payment provider for IZAKHONO.
-- Preserve historical records and adapter code, but disable alternative live routes.

update public.izp_routing_rules
   set status = 'disabled',
       conditions = coalesce(conditions, '{}'::jsonb) || jsonb_build_object('enabled', false)
 where provider_code in ('payfast', 'paystack', 'ozow');

update public.izp_provider_accounts
   set status = 'disabled',
       updated_at = now()
 where code in ('payfast', 'paystack', 'ozow');
