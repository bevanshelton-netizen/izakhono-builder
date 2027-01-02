import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationUrl = new URL("../migrations/0003_tenant_isolation.sql", import.meta.url);
const migration = await readFile(migrationUrl, "utf8");

test("tenant isolation migration forces RLS on all tenant-owned tables", () => {
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /current_setting\(''app\.tenant_id'', true\)/);
  for (const table of [
    "ride_accounts", "ride_nav_providers", "ride_fleets", "ride_vehicles",
    "ride_driver_profiles", "ride_trips", "ride_trip_events", "ride_payments",
    "ride_ledger_entries", "ride_safety_incidents", "ride_audit_events",
    "ride_idempotency", "ride_dispatch_offers", "ride_location_updates",
    "ride_emergency_actions",
  ]) assert.ok(migration.includes("'" + table + "'"), "missing RLS table " + table);
  assert.match(migration, /ride_tenants_self_scope/);
});

test("ledger payment references are constrained by tenant and payment identity", () => {
  assert.match(migration, /UNIQUE \(tenant_id, id\)/);
  assert.match(migration, /FOREIGN KEY \(tenant_id, payment_id\) REFERENCES ride_payments \(tenant_id, id\)/);
  assert.match(migration, /DROP CONSTRAINT IF EXISTS ride_ledger_entries_payment_id_fkey/);
});
