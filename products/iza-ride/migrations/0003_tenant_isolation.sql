-- IZA RIDE tenant isolation and cross-tenant payment-reference protection.
-- The owned API must SET LOCAL app.tenant_id after FORTRESS authorization
-- inside each database transaction. The application DB role must not be a
-- superuser or have BYPASSRLS. FORCE RLS also applies to table owners.
BEGIN;

ALTER TABLE ride_payments ADD CONSTRAINT ride_payments_tenant_id_id_key UNIQUE (tenant_id, id);
ALTER TABLE ride_ledger_entries DROP CONSTRAINT IF EXISTS ride_ledger_entries_payment_id_fkey;
ALTER TABLE ride_ledger_entries
  ADD CONSTRAINT ride_ledger_entries_payment_tenant_fk
  FOREIGN KEY (tenant_id, payment_id) REFERENCES ride_payments (tenant_id, id);

CREATE INDEX IF NOT EXISTS ride_payments_tenant_status_idx ON ride_payments (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS ride_ledger_tenant_trip_idx ON ride_ledger_entries (tenant_id, trip_id, created_at DESC);

DO $$
DECLARE
  table_name text;
  tenant_tables text[] := ARRAY[
    'ride_accounts','ride_nav_providers','ride_fleets','ride_vehicles',
    'ride_driver_profiles','ride_trips','ride_trip_events','ride_payments',
    'ride_ledger_entries','ride_safety_incidents','ride_audit_events',
    'ride_idempotency','ride_dispatch_offers','ride_location_updates',
    'ride_emergency_actions'
  ];
BEGIN
  FOREACH table_name IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      table_name || '_tenant_isolation', table_name
    );
  END LOOP;
END $$;

ALTER TABLE ride_tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE ride_tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY ride_tenants_self_scope ON ride_tenants
  USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid);

COMMENT ON POLICY ride_accounts_tenant_isolation ON ride_accounts IS
  'Tenant context must be set transaction-locally by the authenticated FORTRESS API boundary.';
COMMENT ON POLICY ride_tenants_self_scope ON ride_tenants IS
  'Tenant rows are visible only when the transaction tenant matches the tenant primary key.';

COMMIT;
