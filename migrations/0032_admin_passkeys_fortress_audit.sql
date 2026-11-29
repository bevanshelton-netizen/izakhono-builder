-- IZAKHONO administrator identity, WebAuthn credentials and FORTRESS audit.
-- Source-only migration: apply only after environment and backup review.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS izakhono_admin_principals (
  subject_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('active','disabled','locked')),
  roles_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS izakhono_admin_passkey_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('registration','authentication','step-up')),
  subject_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  action TEXT
);
CREATE INDEX IF NOT EXISTS idx_izakhono_passkey_challenges_expiry
  ON izakhono_admin_passkey_challenges(expires_at);

CREATE TABLE IF NOT EXISTS izakhono_admin_passkey_credentials (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES izakhono_admin_principals(subject_id),
  credential_id TEXT NOT NULL UNIQUE,
  public_key BLOB NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_izakhono_passkey_credentials_subject
  ON izakhono_admin_passkey_credentials(subject_id);

CREATE TABLE IF NOT EXISTS izakhono_admin_sessions (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES izakhono_admin_principals(subject_id),
  credential_id TEXT NOT NULL REFERENCES izakhono_admin_passkey_credentials(credential_id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_izakhono_admin_sessions_subject
  ON izakhono_admin_sessions(subject_id);
CREATE INDEX IF NOT EXISTS idx_izakhono_admin_sessions_credential
  ON izakhono_admin_sessions(credential_id);
CREATE INDEX IF NOT EXISTS idx_izakhono_admin_sessions_expiry
  ON izakhono_admin_sessions(expires_at);

-- FORTRESS owns the policy principal and role state independently of IZAKHONO login records.
CREATE TABLE IF NOT EXISTS fortress_security_principals (
  principal_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER','SECURITY_ADMIN','ANALYST','VIEWER')),
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fortress_principals_tenant
  ON fortress_security_principals(tenant_id, active);

-- FORTRESS-owned append-only event contract; no application route exposes UPDATE/DELETE.
CREATE TABLE IF NOT EXISTS fortress_security_audit_events (
  id TEXT PRIMARY KEY,
  occurred_at TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ALLOWED','DENIED')),
  reason TEXT NOT NULL DEFAULT '',
  evidence_digest TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fortress_audit_principal_time
  ON fortress_security_audit_events(principal_id, occurred_at);

CREATE TRIGGER IF NOT EXISTS fortress_audit_reject_update
BEFORE UPDATE ON fortress_security_audit_events
BEGIN
  SELECT RAISE(ABORT, 'FORTRESS audit events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS fortress_audit_reject_delete
BEFORE DELETE ON fortress_security_audit_events
BEGIN
  SELECT RAISE(ABORT, 'FORTRESS audit events are append-only');
END;

CREATE TABLE IF NOT EXISTS izakhono_admin_passkey_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  attempt_count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_izakhono_passkey_rate_window
  ON izakhono_admin_passkey_rate_limits(window_start);
