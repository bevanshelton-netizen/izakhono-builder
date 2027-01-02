BEGIN;

-- A ledger row must never reference a payment owned by another tenant.
ALTER TABLE ride_payments
  ADD CONSTRAINT ride_payments_tenant_id_id_key UNIQUE (tenant_id, id);
ALTER TABLE ride_ledger_entries
  DROP CONSTRAINT ride_ledger_entries_payment_id_fkey;
ALTER TABLE ride_ledger_entries
  ADD CONSTRAINT ride_ledger_entries_tenant_payment_fkey
  FOREIGN KEY (tenant_id, payment_id)
  REFERENCES ride_payments (tenant_id, id);

-- Tenant context is set by the trusted IZAKHONO server adapter inside each
-- transaction after FORTRESS authorization. Missing context returns no rows
-- and rejects writes. Client-facing users must never receive direct DB access.
DO $$
DECLARE
  table_name text;
  tenant_column text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'ride_tenants','ride_accounts','ride_nav_providers','ride_fleets',
    'ride_vehicles','ride_driver_profiles','ride_trips','ride_trip_events',
    'ride_payments','ride_ledger_entries','ride_safety_incidents',
    'ride_audit_events','ride_idempotency','ride_dispatch_offers',
    'ride_location_updates','ride_emergency_actions'
  ] LOOP
    tenant_column := CASE WHEN table_name = 'ride_tenants' THEN 'id' ELSE 'tenant_id' END;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', table_name || '_tenant_policy', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (%I = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (%I = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      table_name || '_tenant_policy', table_name, tenant_column, tenant_column
    );
  END LOOP;
END $$;

-- Audit actor identity must be the actor bound by the trusted FORTRESS adapter.
CREATE OR REPLACE FUNCTION ride_enforce_audit_context()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  trusted_actor text;
BEGIN
  trusted_actor := nullif(current_setting('app.actor_subject', true), '');
  IF trusted_actor IS NULL OR NEW.actor_subject IS DISTINCT FROM trusted_actor THEN
    RAISE EXCEPTION 'RIDE_AUDIT_ACTOR_MISMATCH' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS ride_audit_actor_context ON ride_audit_events;
CREATE TRIGGER ride_audit_actor_context
  BEFORE INSERT ON ride_audit_events
  FOR EACH ROW EXECUTE FUNCTION ride_enforce_audit_context();

-- Audit history is append-only. Corrections must be represented by new events.
CREATE OR REPLACE FUNCTION ride_reject_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RIDE_AUDIT_APPEND_ONLY' USING ERRCODE = '55000';
END;
$$;
DROP TRIGGER IF EXISTS ride_audit_no_update_delete ON ride_audit_events;
CREATE TRIGGER ride_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON ride_audit_events
  FOR EACH ROW EXECUTE FUNCTION ride_reject_audit_mutation();
DROP TRIGGER IF EXISTS ride_audit_no_truncate ON ride_audit_events;
CREATE TRIGGER ride_audit_no_truncate
  BEFORE TRUNCATE ON ride_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION ride_reject_audit_mutation();

COMMIT;
