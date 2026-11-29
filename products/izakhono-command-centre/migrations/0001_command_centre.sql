-- IZAKHONO Command Centre persistence foundation (Cloudflare D1 / SQLite).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS cc_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('PHYSICAL_CONSTRUCTION','DIGITAL_PRODUCT','HOSTING_INFRASTRUCTURE','BUSINESS_SYSTEM','AI_SYSTEM','INTEGRATION')),
  status TEXT NOT NULL CHECK (status IN ('INTAKE','PLANNED','IN_PROGRESS','BLOCKED','IN_VERIFICATION','ACCEPTED','OPERATIONAL','RETIRED')),
  owner_id TEXT NOT NULL,
  supervisor_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);

CREATE TABLE IF NOT EXISTS cc_assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES cc_projects(id),
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  logical_node_id TEXT,
  runtime_host TEXT,
  runtime_host_is_separate INTEGER NOT NULL DEFAULT 0 CHECK (runtime_host_is_separate IN (0,1)),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  CHECK (logical_node_id IS NULL OR logical_node_id <> 'NODE01' OR (runtime_host IS NOT NULL AND runtime_host <> 'NODE01' AND runtime_host_is_separate = 1))
);

CREATE TABLE IF NOT EXISTS cc_incidents (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES cc_projects(id),
  asset_id TEXT REFERENCES cc_assets(id),
  title TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('P1','P2','P3','P4')),
  status TEXT NOT NULL CHECK (status IN ('DETECTED','CLASSIFIED','ASSIGNED','ACKNOWLEDGED','INVESTIGATING','AWAITING_APPROVAL','RESOLVED','VERIFYING','CLOSED','REOPENED')),
  assigned_to TEXT,
  detected_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);

CREATE INDEX IF NOT EXISTS cc_incidents_project_status_idx ON cc_incidents(project_id,status);
CREATE INDEX IF NOT EXISTS cc_incidents_severity_status_idx ON cc_incidents(severity,status);

CREATE TABLE IF NOT EXISTS cc_audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  details_json TEXT NOT NULL CHECK (json_valid(details_json))
);
CREATE INDEX IF NOT EXISTS cc_audit_entity_idx ON cc_audit_events(entity_type,entity_id,occurred_at);

CREATE TRIGGER IF NOT EXISTS cc_audit_no_update
BEFORE UPDATE ON cc_audit_events BEGIN
  SELECT RAISE(ABORT, 'command-centre audit events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS cc_audit_no_delete
BEFORE DELETE ON cc_audit_events BEGIN
  SELECT RAISE(ABORT, 'command-centre audit events are append-only');
END;
