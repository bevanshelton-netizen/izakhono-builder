-- Run once as the IZAKHONO PostgreSQL administrator after migrations 0001–0007.
-- No password is embedded. Configure password/certificate authentication via
-- the IZAKHONO secret store and private database network policy.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='iza_ride_app') THEN
    EXECUTE 'CREATE ROLE iza_ride_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS';
  END IF;
END $$;
ALTER ROLE iza_ride_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO iza_ride_app;

GRANT SELECT ON ride_tenants,ride_accounts,ride_nav_providers,ride_fleets,ride_vehicles,ride_schema_migrations TO iza_ride_app;
GRANT SELECT,UPDATE ON ride_driver_profiles TO iza_ride_app;
GRANT SELECT,INSERT,UPDATE ON ride_trips,ride_payments,ride_idempotency,ride_dispatch_offers,ride_safety_incidents,ride_emergency_actions,ride_quote_tokens TO iza_ride_app;
GRANT SELECT,INSERT ON ride_trip_events,ride_ledger_entries,ride_audit_events,ride_location_updates TO iza_ride_app;
GRANT USAGE,SELECT ON SEQUENCE ride_trip_events_id_seq,ride_ledger_entries_id_seq,ride_audit_events_id_seq,ride_location_updates_id_seq TO iza_ride_app;

-- Intentionally no UPDATE/DELETE/TRUNCATE grants on the append-only ledger,
-- event, location and audit tables. RLS remains mandatory for every request.
