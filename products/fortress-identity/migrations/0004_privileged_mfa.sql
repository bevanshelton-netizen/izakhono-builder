CREATE TABLE mfa_credentials (
  principal_id TEXT PRIMARY KEY REFERENCES principals(id) ON DELETE CASCADE,
  encrypted_secret TEXT NOT NULL,
  key_version TEXT NOT NULL,
  verified_at INTEGER,
  last_used_step INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE mfa_challenges (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES principals(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK(purpose IN ('enroll','challenge')),
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL,
  ip_hash TEXT
);
CREATE INDEX mfa_challenges_expiry ON mfa_challenges(expires_at,consumed_at);

CREATE TABLE mfa_recovery_batches (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL UNIQUE REFERENCES mfa_challenges(id),
  principal_id TEXT NOT NULL REFERENCES principals(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE TABLE mfa_recovery_codes (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES mfa_recovery_batches(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES principals(id) ON DELETE CASCADE,
  salt TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX mfa_recovery_codes_principal ON mfa_recovery_codes(principal_id,used_at);
