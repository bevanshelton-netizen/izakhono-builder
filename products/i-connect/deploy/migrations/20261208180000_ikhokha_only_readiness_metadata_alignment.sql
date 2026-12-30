-- Align legacy production-readiness metadata with the iKhokha-only provider directive.
-- This is descriptive readiness metadata only; it does not enable a provider,
-- create a connection, alter credentials, or permit money movement.

update public.pay_production_readiness
   set evidence = jsonb_build_object(
         'provider', 'ikhokha',
         'provider_count', 1,
         'active_connections', 0,
         'sole_provider', true
       ),
       notes = 'iKhokha is the sole supported payment provider adapter. No active provider connection is approved; global expansion remains conditional.',
       checked_at = now()
 where check_code = 'GLOBAL_NETWORK'
   and category = 'Scale';
