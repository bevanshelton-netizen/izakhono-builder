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
    RAISE EXCEPTION 'IZA_RIDE_SCHEMA_CHAIN_INCOMPLETE';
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
