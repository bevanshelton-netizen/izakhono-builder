PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 160),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id),
  role TEXT NOT NULL CHECK(role IN ('owner','admin','operator','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','removed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, organisation_id)
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id),
  owner_member_id TEXT NOT NULL,
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 120),
  platform TEXT NOT NULL DEFAULT 'android' CHECK(platform = 'android'),
  manufacturer TEXT, model TEXT, os_version TEXT, app_version TEXT,
  management_profile TEXT NOT NULL DEFAULT 'personal' CHECK(management_profile IN ('personal','corporate_managed')),
  status TEXT NOT NULL DEFAULT 'pending_pairing' CHECK(status IN ('pending_pairing','active','offline','revoked')),
  paired_at TEXT, last_seen_at TEXT, revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_member_id, organisation_id) REFERENCES members(id, organisation_id),
  UNIQUE(id, organisation_id)
);
CREATE TABLE IF NOT EXISTS device_credentials (
  id TEXT PRIMARY KEY, organisation_id TEXT NOT NULL, device_id TEXT NOT NULL,
  credential_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL, revoked_at TEXT,
  FOREIGN KEY(device_id, organisation_id) REFERENCES devices(id, organisation_id)
);
CREATE TABLE IF NOT EXISTS app_inventory (
  id TEXT PRIMARY KEY, organisation_id TEXT NOT NULL, device_id TEXT NOT NULL,
  package_name TEXT NOT NULL, app_label TEXT, app_version TEXT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0,1)),
  is_updated_system INTEGER NOT NULL DEFAULT 0 CHECK(is_updated_system IN (0,1)),
  installer TEXT,
  classification TEXT NOT NULL DEFAULT 'review' CHECK(classification IN ('protected','user-installed','updated-system','system-review')),
  observed_at TEXT NOT NULL,
  FOREIGN KEY(device_id, organisation_id) REFERENCES devices(id, organisation_id),
  UNIQUE(device_id, package_name)
);
CREATE TABLE IF NOT EXISTS action_proposals (
  id TEXT PRIMARY KEY, organisation_id TEXT NOT NULL, device_id TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK(action_type IN ('INVENTORY_REFRESH','HEALTH_CHECK','APP_OPEN_UNINSTALL_SCREEN','APP_DISABLE','APP_UNINSTALL_USER')),
  payload_json TEXT NOT NULL DEFAULT '{}',
  risk TEXT NOT NULL CHECK(risk IN ('read-only','user-mediated','disruptive','destructive')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 8 AND 500),
  requested_by TEXT NOT NULL REFERENCES members(id),
  state TEXT NOT NULL CHECK(state IN ('queued','pending_approval','approved','dispatched','succeeded','failed','cancelled','user_declined')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_by TEXT REFERENCES members(id), approved_at TEXT, dispatched_at TEXT, completed_at TEXT, result_json TEXT,
  FOREIGN KEY(device_id, organisation_id) REFERENCES devices(id, organisation_id),
  CHECK((state NOT IN ('approved','dispatched','succeeded','failed','user_declined')) OR approved_at IS NOT NULL OR action_type IN ('INVENTORY_REFRESH','HEALTH_CHECK'))
);
CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY, organisation_id TEXT NOT NULL REFERENCES organisations(id),
  actor_id TEXT NOT NULL, device_id TEXT REFERENCES devices(id),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 100),
  subject_id TEXT, details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, previous_hash TEXT, event_hash TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_members_org_status ON members(organisation_id, status);
CREATE INDEX IF NOT EXISTS idx_devices_org_status ON devices(organisation_id, status);
CREATE INDEX IF NOT EXISTS idx_credentials_device_expiry ON device_credentials(device_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_inventory_device_package ON app_inventory(device_id, package_name);
CREATE INDEX IF NOT EXISTS idx_actions_org_state_created ON action_proposals(organisation_id, state, created_at);
CREATE INDEX IF NOT EXISTS idx_actions_device_state ON action_proposals(device_id, state);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON audit_events(organisation_id, created_at);
CREATE TRIGGER IF NOT EXISTS audit_events_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_events_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END;
