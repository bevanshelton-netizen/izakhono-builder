-- WORKNOW identity bridge: customer identity is authenticated by IZAKHONO;
-- this table grants explicit, revocable access to a WORKNOW tenant.
-- tenant_id is an opaque application-generated identifier, never a client claim.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS worknow_customer_tenant_memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('candidate','owner','admin','recruiter','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','revoked')),
  granted_by TEXT,
  granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  UNIQUE(tenant_id, customer_id),
  FOREIGN KEY(customer_id) REFERENCES builder_customers(id) ON DELETE RESTRICT,
  FOREIGN KEY(granted_by) REFERENCES builder_customers(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_worknow_customer_membership_lookup
  ON worknow_customer_tenant_memberships(customer_id, tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_worknow_tenant_members
  ON worknow_customer_tenant_memberships(tenant_id, role, status);
