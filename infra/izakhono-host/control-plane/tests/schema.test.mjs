import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../migrations/001_host_tenant_project_foundation.sql", import.meta.url), "utf8");

test("tenant and project schema enforces tenant-scoped identity and unique slugs", () => {
  assert.match(migration, /PRIMARY KEY \(tenant_id, user_id\)/);
  assert.match(migration, /UNIQUE \(tenant_id, slug\)/);
  assert.match(migration, /FOREIGN KEY \(tenant_id, project_id\)/);
  assert.match(migration, /CHECK \(role IN \('owner','admin','operator','viewer'\)\)/);
});

test("row-level security is enabled and requires active membership", () => {
  for (const table of ["tenants", "tenant_memberships", "projects", "audit_events"]) {
    assert.match(migration, new RegExp("ALTER TABLE izakhono_host\\." + table + " ENABLE ROW LEVEL SECURITY"));
  }
  assert.match(migration, /m\.status = 'active'/);
  assert.match(migration, /tenant_id IS NOT NULL AND EXISTS/);
  assert.match(migration, /CREATE POLICY audit_events_insert_self[\s\S]*?FOR INSERT WITH CHECK/);
  assert.match(migration, /actor_user_id = izakhono_host\.current_user_id\(\)/);
  assert.match(migration, /current_setting\('app\.izakhono\.user_id', true\)/);
});

test("audit trail is append-only by policy and migration is additive", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS izakhono_host\.audit_events/);
  assert.match(migration, /No UPDATE\/DELETE policies are granted for audit events/);
  assert.match(migration, /custom PostgreSQL GUC is not an unforgeable identity primitive/);
  assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE TABLE|DROP SCHEMA/i);
});
