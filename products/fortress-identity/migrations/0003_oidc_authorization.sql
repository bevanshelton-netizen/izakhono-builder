ALTER TABLE refresh_sessions ADD COLUMN mfa_verified_at INTEGER;
ALTER TABLE refresh_sessions ADD COLUMN mfa_amr_json TEXT NOT NULL DEFAULT '["pwd"]';

CREATE TABLE oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  client_secret_hash TEXT NOT NULL,
  audience TEXT NOT NULL,
  redirect_uris_json TEXT NOT NULL,
  allowed_scopes_json TEXT NOT NULL,
  require_mfa INTEGER NOT NULL DEFAULT 1 CHECK(require_mfa IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE oauth_authorization_codes (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id),
  principal_id TEXT NOT NULL REFERENCES principals(id),
  redirect_uri TEXT NOT NULL,
  nonce TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  auth_time INTEGER NOT NULL,
  acr TEXT NOT NULL,
  amr_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX oauth_authorization_codes_expiry ON oauth_authorization_codes(expires_at,consumed_at);

CREATE TABLE oauth_access_sessions (
  jti TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id),
  principal_id TEXT NOT NULL REFERENCES principals(id),
  scopes_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX oauth_access_sessions_principal ON oauth_access_sessions(principal_id,expires_at);
CREATE INDEX oauth_access_sessions_client ON oauth_access_sessions(client_id,expires_at);

CREATE TABLE oauth_principal_scopes (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id),
  principal_id TEXT NOT NULL REFERENCES principals(id),
  scope TEXT NOT NULL,
  granted_by TEXT NOT NULL REFERENCES principals(id),
  granted_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_by TEXT REFERENCES principals(id),
  UNIQUE(client_id,principal_id,scope)
);
CREATE INDEX oauth_principal_scopes_active ON oauth_principal_scopes(client_id,principal_id,revoked_at);

CREATE TABLE oauth_scope_audit (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id),
  principal_id TEXT NOT NULL REFERENCES principals(id),
  scope TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('grant','revoke')),
  actor_principal_id TEXT NOT NULL REFERENCES principals(id),
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX oauth_scope_audit_time ON oauth_scope_audit(created_at);

CREATE TABLE oauth_client_audit (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id),
  action TEXT NOT NULL CHECK(action IN ('create','disable','rotate_secret')),
  actor_principal_id TEXT NOT NULL REFERENCES principals(id),
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX oauth_client_audit_time ON oauth_client_audit(created_at);
