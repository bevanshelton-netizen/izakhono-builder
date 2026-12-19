-- PostgreSQL reference migration. Not yet applied to a production database.
CREATE TABLE IF NOT EXISTS organisations (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS members (
  id text PRIMARY KEY,
  organisation_id text NOT NULL REFERENCES organisations(id),
  role text NOT NULL CHECK (role IN ('owner','admin','operator','viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, organisation_id)
);
CREATE TABLE IF NOT EXISTS devices (
  id text PRIMARY KEY,
  organisation_id text NOT NULL REFERENCES organisations(id),
  owner_member_id text NOT NULL,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  platform text NOT NULL DEFAULT 'android' CHECK (platform = 'android'),
  manufacturer text,
  model text,
  os_version text,
  app_version text,
  management_profile text NOT NULL DEFAULT 'personal' CHECK (management_profile IN ('personal','corporate_managed')),
  status text NOT NULL DEFAULT 'pending_pairing' CHECK (status IN ('pending_pairing','paired_pending_activation','active','offline','revoked')),
  paired_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_member_id, organisation_id) REFERENCES members(id, organisation_id),
  UNIQUE (id, organisation_id)
);
CREATE TABLE IF NOT EXISTS pairing_challenges (
  id text PRIMARY KEY,
  organisation_id text NOT NULL,
  device_id text NOT NULL,
  challenge_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  FOREIGN KEY (device_id, organisation_id) REFERENCES devices(id, organisation_id)
);
CREATE TABLE IF NOT EXISTS device_credentials (
  id text PRIMARY KEY,
  organisation_id text NOT NULL,
  device_id text NOT NULL,
  public_key text NOT NULL,
  credential_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  FOREIGN KEY (device_id, organisation_id) REFERENCES devices(id, organisation_id)
);
CREATE TABLE IF NOT EXISTS app_inventory (
  id text PRIMARY KEY,
  organisation_id text NOT NULL,
  device_id text NOT NULL,
  package_name text NOT NULL,
  app_label text,
  app_version text,
  is_system boolean NOT NULL DEFAULT false,
  is_updated_system boolean NOT NULL DEFAULT false,
  installer text,
  classification text NOT NULL DEFAULT 'system-review' CHECK (classification IN ('protected','user-installed','updated-system','system-review')),
  observed_at timestamptz NOT NULL,
  FOREIGN KEY (device_id, organisation_id) REFERENCES devices(id, organisation_id),
  UNIQUE (device_id, package_name)
);
CREATE TABLE IF NOT EXISTS action_proposals (
  id text PRIMARY KEY,
  organisation_id text NOT NULL,
  device_id text NOT NULL,
  action_type text NOT NULL CHECK (action_type IN ('INVENTORY_REFRESH','HEALTH_CHECK','APP_OPEN_UNINSTALL_SCREEN','APP_DISABLE','APP_UNINSTALL_USER')),
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  risk text NOT NULL CHECK (risk IN ('read-only','user-mediated','disruptive','destructive')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 8 AND 500),
  requested_by text NOT NULL REFERENCES members(id),
  state text NOT NULL CHECK (state IN ('queued','pending_approval','approved','dispatched','succeeded','failed','cancelled','user_declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by text REFERENCES members(id),
  approved_at timestamptz,
  dispatched_at timestamptz,
  completed_at timestamptz,
  result_json jsonb,
  FOREIGN KEY (device_id, organisation_id) REFERENCES devices(id, organisation_id)
);
CREATE TABLE IF NOT EXISTS audit_events (
  id text PRIMARY KEY,
  organisation_id text NOT NULL REFERENCES organisations(id),
  actor_id text NOT NULL,
  device_id text REFERENCES devices(id),
  event_type text NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 100),
  subject_id text,
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  previous_hash text,
  event_hash text NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_members_org_status ON members(organisation_id, status);
CREATE INDEX IF NOT EXISTS idx_devices_org_status ON devices(organisation_id, status);
CREATE INDEX IF NOT EXISTS idx_credentials_device_expiry ON device_credentials(device_id, expires_at);\nCREATE INDEX IF NOT EXISTS idx_pairing_challenge_device_expiry ON pairing_challenges(device_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_inventory_device_package ON app_inventory(device_id, package_name);
CREATE INDEX IF NOT EXISTS idx_actions_org_state_created ON action_proposals(organisation_id, state, created_at);
CREATE INDEX IF NOT EXISTS idx_actions_device_state ON action_proposals(device_id, state);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON audit_events(organisation_id, created_at);

CREATE OR REPLACE FUNCTION izakhono_prevent_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit events are append-only';
END;
$$;
DROP TRIGGER IF EXISTS audit_events_no_update ON audit_events;
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION izakhono_prevent_audit_mutation();

-- Tenant isolation policies are enabled only after the production auth
-- integration defines a trusted organisation claim and policy role.
