-- Run as the least-privilege production application role.
DO $$
BEGIN
  IF (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'APPLICATION ROLE MUST NOT BE SUPERUSER OR BYPASS RLS';
  END IF;
  IF has_table_privilege(current_user,'ride_audit_events','UPDATE')
     OR has_table_privilege(current_user,'ride_audit_events','DELETE')
     OR has_table_privilege(current_user,'ride_audit_events','TRUNCATE') THEN
    RAISE EXCEPTION 'APPLICATION ROLE MUST NOT MUTATE OR TRUNCATE AUDIT';
  END IF;
  IF has_table_privilege(current_user,'ride_ledger_entries','UPDATE')
     OR has_table_privilege(current_user,'ride_ledger_entries','DELETE')
     OR has_table_privilege(current_user,'ride_ledger_entries','TRUNCATE') THEN
    RAISE EXCEPTION 'APPLICATION ROLE MUST NOT MUTATE OR TRUNCATE LEDGER';
  END IF;
  IF has_table_privilege(current_user,'ride_trip_events','UPDATE')
     OR has_table_privilege(current_user,'ride_trip_events','DELETE')
     OR has_table_privilege(current_user,'ride_location_updates','DELETE') THEN
    RAISE EXCEPTION 'APPLICATION ROLE MUST NOT REWRITE EVENT OR LOCATION HISTORY';
  END IF;
  IF NOT has_table_privilege(current_user,'ride_trips','INSERT')
     OR NOT has_table_privilege(current_user,'ride_trips','UPDATE')
     OR NOT has_table_privilege(current_user,'ride_payments','INSERT')
     OR NOT has_sequence_privilege(current_user,'ride_trip_events_id_seq','USAGE') THEN
    RAISE EXCEPTION 'APPLICATION ROLE MISSING REQUIRED API PRIVILEGES';
  END IF;
END $$;
SELECT count(*) AS schema_migrations FROM ride_schema_migrations;
