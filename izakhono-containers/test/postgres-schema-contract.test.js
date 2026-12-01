const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const migration = fs.readFileSync(
  path.join(__dirname, "..", "migrations", "001_initial_control_plane.sql"),
  "utf8"
);

test("initial PostgreSQL schema declares the control-plane data model", () => {
  for (const table of [
    "iz_schema_migrations", "iz_nodes", "iz_images", "iz_builds",
    "iz_deployments", "iz_workloads", "iz_audit_events"
  ]) {
    assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS " + table + "\\s*\\("), `missing table ${table}`);
  }
});

test("control-plane schema includes integrity constraints and lookup indexes", () => {
  assert.match(migration, /credential_hash CHAR\(64\)/);
  assert.match(migration, /REFERENCES iz_nodes\(name\)/);
  assert.match(migration, /CHECK \(status IN \('queued','claimed','running','succeeded','failed'\)\)/);
  assert.match(migration, /event_hash CHAR\(64\) NOT NULL UNIQUE/);
  assert.match(migration, /iz_nodes_status_last_seen_idx/);
  assert.match(migration, /iz_deployments_node_status_idx/);
  assert.match(migration, /iz_workloads_node_status_created_idx/);
  assert.match(migration, /iz_audit_events_occurred_at_idx/);
});

test("initial PostgreSQL migration is transaction-wrapped and versioned", () => {
  assert.match(migration.trim(), /^BEGIN;/);
  assert.match(migration.trim(), /COMMIT;$/);
  assert.match(migration, /001_initial_control_plane/);
});
