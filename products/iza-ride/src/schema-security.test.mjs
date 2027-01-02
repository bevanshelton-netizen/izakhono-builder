import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("NAV provider foreign keys include tenant identity",async()=>{
 const sql=await readFile(new URL("../migrations/0004_nav_tenant_foreign_keys.sql",import.meta.url),"utf8");
 assert.match(sql,/UNIQUE \(tenant_id,id\)/);
 assert.equal((sql.match(/FOREIGN KEY \(tenant_id,nav_provider_id\)\s*REFERENCES ride_nav_providers\(tenant_id,id\)/g)||[]).length,2);
 assert.match(sql,/ride_fleets_tenant_nav_provider_fk/);
 assert.match(sql,/ride_driver_profiles_tenant_nav_provider_fk/);
});
test("FORTRESS tenant hardening migration sets tenant and actor scope and append-only audit",async()=>{
 const sql=await readFile(new URL("../migrations/0003_fortress_tenant_hardening.sql",import.meta.url),"utf8");
 assert.match(sql,/FORCE ROW LEVEL SECURITY/);
 assert.match(sql,/app\.tenant_id/);
 assert.match(sql,/app\.actor_subject/);
 assert.match(sql,/BEFORE UPDATE OR DELETE ON ride_audit_events/);
 assert.match(sql,/BEFORE TRUNCATE ON ride_audit_events/);
});

test("ride class and passenger capacity are constrained in the database",async()=>{
 const sql=await readFile(new URL("../migrations/0005_ride_type_and_capacity.sql",import.meta.url),"utf8");
 assert.match(sql,/ride_type text NOT NULL DEFAULT 'standard'/);
 assert.match(sql,/ride_type IN \('standard','comfort','xl'\)/);
 assert.match(sql,/seats_required smallint NOT NULL DEFAULT 1/);
 assert.match(sql,/seats_required BETWEEN 1 AND 20/);
});

test("schema readiness migration records the entire ordered chain",async()=>{
 const sql=await readFile(new URL("../migrations/0006_schema_readiness.sql",import.meta.url),"utf8");
 for(const version of ["0001_iza_ride_core","0002_dispatch_safety","0003_fortress_tenant_hardening","0004_nav_tenant_foreign_keys","0005_ride_type_and_capacity","0006_schema_readiness"])assert.ok(sql.includes(version));
 assert.match(sql,/IZA_RIDE_SCHEMA_CHAIN_INCOMPLETE/);
 assert.match(sql,/GRANT SELECT ON ride_schema_migrations TO PUBLIC/);
});

test("application role script is least-privilege and cannot bypass RLS",async()=>{
 const sql=await readFile(new URL("../ops/create-app-role.sql",import.meta.url),"utf8");
 assert.match(sql,/NOSUPERUSER/);assert.match(sql,/NOBYPASSRLS/);
 assert.match(sql,/GRANT SELECT,INSERT ON ride_trip_events,ride_ledger_entries,ride_audit_events,ride_location_updates/);
 assert.doesNotMatch(sql,/GRANT ALL/);
 assert.doesNotMatch(sql,/GRANT DELETE|GRANT TRUNCATE/);
});


test("server-bound quote tokens are tenant-scoped, expiring and single-use",async()=>{
 const sql=await readFile(new URL("../migrations/0007_server_bound_quote_tokens.sql",import.meta.url),"utf8");
 assert.match(sql,/CREATE TABLE ride_quote_tokens/);
 assert.match(sql,/FOREIGN KEY\s*\(tenant_id,passenger_account_id\)\s*REFERENCES ride_accounts\(tenant_id,id\)/);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);assert.match(sql,/FORCE ROW LEVEL SECURITY/);
 assert.match(sql,/ride_quote_tokens_tenant_policy/);assert.match(sql,/consumed_at timestamptz/);
 assert.match(sql,/0007_server_bound_quote_tokens/);
});
