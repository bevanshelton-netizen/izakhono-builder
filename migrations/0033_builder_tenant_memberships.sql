-- Builder organization tenants and explicit customer membership.
-- A customer identity may belong to multiple tenants; callers must resolve membership
-- from a verified session before constructing a tenant-scoped Builder store.
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS builder_tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_customer_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK(status IN ('active','suspended','closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_customer_id) REFERENCES builder_customers(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_builder_tenants_owner
  ON builder_tenants(owner_customer_id, status, created_at);

CREATE TABLE IF NOT EXISTS builder_tenant_memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','admin','member','viewer')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK(status IN ('active','suspended','revoked')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tenant_id, customer_id),
  FOREIGN KEY(tenant_id) REFERENCES builder_tenants(id) ON DELETE CASCADE,
  FOREIGN KEY(customer_id) REFERENCES builder_customers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_builder_tenant_memberships_customer
  ON builder_tenant_memberships(customer_id, status, tenant_id);
CREATE INDEX IF NOT EXISTS idx_builder_tenant_memberships_tenant
  ON builder_tenant_memberships(tenant_id, status, role);
