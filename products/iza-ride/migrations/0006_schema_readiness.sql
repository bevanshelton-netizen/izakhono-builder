-- Durable schema marker. This migration is reached only after 0001–0005 succeed.
BEGIN;
CREATE TABLE IF NOT EXISTS ride_schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
DO $$
BEGIN
  IF to_regclass('public.ride_trips') IS NULL
     OR to_regclass('public.ride_accounts') IS NULL
     OR to_regclass('public.ride_idempotency') IS NULL
     OR to_regclass('public.ride_dispatch_offers') IS NULL
     OR to_regclass('public.ride_emergency_actions') IS NULL
     OR to_regclass('public.ride_ledger_entries') IS NULL
     OR to_regclass('public.ride_nav_providers') IS NULL
     OR to_regclass('public.ride_safety_incidents') IS NULL THEN
    RAISE EXCEPTION 'IZA_RIDE_SCHEMA_CHAIN_INCOMPLETE: required tables missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='ride_trips' AND column_name='ride_type'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='ride_trips' AND column_name='seats_required'
  ) THEN
    RAISE EXCEPTION 'IZA_RIDE_SCHEMA_CHAIN_INCOMPLETE: ride class migration missing';
  END IF;

  RAISE NOTICE 'IZA RIDE constraints fleet=%, driver=%, ledger=%, payment=%',
    EXISTS(SELECT 1 FROM pg_constraint WHERE conname='ride_fleets_tenant_nav_provider_fk'),
    EXISTS(SELECT 1 FROM pg_constraint WHERE conname='ride_driver_profiles_tenant_nav_provider_fk'),
    EXISTS(SELECT 1 FROM pg_constraint WHERE conname='ride_ledger_entries_tenant_payment_fkey'),
    EXISTS(SELECT 1 FROM pg_constraint WHERE conname='ride_payments_tenant_id_id_key');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ride_fleets_tenant_nav_provider_fk')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ride_driver_profiles_tenant_nav_provider_fk')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ride_ledger_entries_tenant_payment_fkey')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ride_payments_tenant_id_id_key') THEN
    RAISE EXCEPTION 'IZA_RIDE_SCHEMA_CHAIN_INCOMPLETE: tenant-composite foreign keys missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='ride_accounts'
      AND c.relrowsecurity AND c.relforcerowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname='ride_audit_actor_context' AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname='ride_audit_no_update_delete' AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname='ride_audit_no_truncate' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'IZA_RIDE_SCHEMA_CHAIN_INCOMPLETE: FORTRESS RLS/audit guards missing';
  END IF;
END $$;

INSERT INTO ride_schema_migrations(version) VALUES
 ('0001_iza_ride_core'),
 ('0002_dispatch_safety'),
 ('0003_fortress_tenant_hardening'),
 ('0004_nav_tenant_foreign_keys'),
 ('0005_ride_type_and_capacity'),
 ('0006_schema_readiness')
ON CONFLICT(version) DO NOTHING;
GRANT SELECT ON ride_schema_migrations TO PUBLIC;
COMMIT;
