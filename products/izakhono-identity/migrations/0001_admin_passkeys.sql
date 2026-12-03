-- IZAKHONO-owned administrator identity and WebAuthn persistence.
-- Apply only to the designated IZAKHONO identity database after review.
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
