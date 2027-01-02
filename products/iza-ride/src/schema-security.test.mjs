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
