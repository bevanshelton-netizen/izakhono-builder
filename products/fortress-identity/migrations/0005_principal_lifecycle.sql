CREATE TABLE principal_invitations (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  display_name TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('SECURITY_ADMIN','ANALYST','VIEWER')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL REFERENCES principals(id),
  identity_verification_reference TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  accepted_principal_id TEXT UNIQUE REFERENCES principals(id),
  revoked_at INTEGER,
  revoked_by TEXT REFERENCES principals(id)
);
CREATE INDEX principal_invitations_expiry ON principal_invitations(expires_at,accepted_at,revoked_at);
CREATE INDEX principal_invitations_email ON principal_invitations(email,created_at);

CREATE TABLE principal_lifecycle_audit (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL CHECK(action IN ('invite','accept_invitation','revoke_invitation','role_change','disable','mfa_reset')),
  principal_id TEXT REFERENCES principals(id),
  invitation_id TEXT REFERENCES principal_invitations(id),
  actor_principal_id TEXT NOT NULL REFERENCES principals(id),
  old_role TEXT,
  new_role TEXT,
  identity_verification_reference TEXT,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX principal_lifecycle_audit_time ON principal_lifecycle_audit(created_at);
