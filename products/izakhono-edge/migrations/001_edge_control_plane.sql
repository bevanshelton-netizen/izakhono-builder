-- IZAKHONO EDGE control-plane schema v1.
-- Tenant isolation is enforced by PostgreSQL RLS. The trusted API must set
-- izakhono.tenant_id transaction-locally after authenticating the caller.
-- Never accept this setting directly from an untrusted client request.

CREATE SCHEMA IF NOT EXISTS edge;

CREATE TABLE IF NOT EXISTS edge.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{2,63}$'),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 160),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, slug)
);

CREATE TABLE IF NOT EXISTS edge.zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES edge.tenants(id),
  fqdn text NOT NULL CHECK (length(fqdn) BETWEEN 3 AND 253 AND fqdn = lower(fqdn)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','active','suspended','deleting')),
  dns_adapter text NOT NULL CHECK (length(dns_adapter) BETWEEN 1 AND 80),
  ownership_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, fqdn),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS edge.security_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES edge.tenants(id),
  policy_key text NOT NULL CHECK (policy_key ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]{2,63}$'),
  version integer NOT NULL CHECK (version > 0),
  policy jsonb NOT NULL CHECK (jsonb_typeof(policy) = 'object'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, policy_key, version)
);

CREATE TABLE IF NOT EXISTS edge.routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES edge.tenants(id),
  zone_id uuid NOT NULL,
  hostname text NOT NULL CHECK (length(hostname) BETWEEN 3 AND 253 AND hostname = lower(hostname)),
  origin_url text NOT NULL CHECK (origin_url ~ '^https://'),
  waf_policy_id uuid NOT NULL,
  cache_mode text NOT NULL DEFAULT 'bypass' CHECK (cache_mode IN ('bypass','static-only','public-cache')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','active','disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, hostname),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES edge.zones(tenant_id, id),
  FOREIGN KEY (tenant_id, waf_policy_id) REFERENCES edge.security_policies(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS edge.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES edge.tenants(id),
  zone_id uuid NOT NULL,
  hostname text NOT NULL CHECK (length(hostname) BETWEEN 3 AND 253 AND hostname = lower(hostname)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','issued','renewing','expired','revoked','failed')),
  fingerprint_sha256 text,
  not_after timestamptz,
  issued_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES edge.zones(tenant_id, id),
  UNIQUE (tenant_id, hostname)
);

-- Signed revisions are append-only. The API must verify Ed25519 signatures
-- before inserting and must reject non-monotonic revisions per tenant/zone.
CREATE TABLE IF NOT EXISTS edge.config_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES edge.tenants(id),
  zone_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  config jsonb NOT NULL CHECK (jsonb_typeof(config) = 'object'),
  digest_sha256 char(64) NOT NULL CHECK (digest_sha256 ~ '^[a-f0-9]{64}$'),
  signature text NOT NULL CHECK (length(signature) BETWEEN 16 AND 2048),
  signing_key_id text NOT NULL CHECK (length(signing_key_id) BETWEEN 1 AND 128),
  published_at timestamptz NOT NULL DEFAULT now(),
  published_by text NOT NULL CHECK (length(published_by) BETWEEN 1 AND 160),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES edge.zones(tenant_id, id),
  UNIQUE (tenant_id, zone_id, revision)
);

-- Append-only operational evidence. No UPDATE or DELETE policy is created.
CREATE TABLE IF NOT EXISTS edge.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES edge.tenants(id),
  actor_id text NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 160),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 120),
  target_type text NOT NULL CHECK (length(target_type) BETWEEN 1 AND 80),
  target_id text,
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(event_data) = 'object'),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS zones_tenant_status_idx ON edge.zones(tenant_id, status);
CREATE INDEX IF NOT EXISTS routes_tenant_status_idx ON edge.routes(tenant_id, status);
CREATE INDEX IF NOT EXISTS certs_tenant_expiry_idx ON edge.certificates(tenant_id, not_after);
CREATE INDEX IF NOT EXISTS config_zone_revision_idx ON edge.config_revisions(tenant_id, zone_id, revision DESC);
CREATE INDEX IF NOT EXISTS audit_tenant_time_idx ON edge.audit_events(tenant_id, occurred_at DESC);

ALTER TABLE edge.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.zones FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.security_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.security_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.routes FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.certificates FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.config_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.config_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.audit_events FORCE ROW LEVEL SECURITY;

-- A tenant can see its own tenant row. Tenant creation and suspension remain
-- a separate privileged control-plane operation.
CREATE POLICY tenant_self_select ON edge.tenants
  FOR SELECT USING (id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY zones_tenant_isolation ON edge.zones
  USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY policies_tenant_isolation ON edge.security_policies
  USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY routes_tenant_isolation ON edge.routes
  USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY certificates_tenant_isolation ON edge.certificates
  USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY revisions_tenant_select ON edge.config_revisions
  FOR SELECT USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY revisions_tenant_insert ON edge.config_revisions
  FOR INSERT WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY audit_tenant_select ON edge.audit_events
  FOR SELECT USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY audit_tenant_insert ON edge.audit_events
  FOR INSERT WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

COMMENT ON SCHEMA edge IS 'IZAKHONO EDGE tenant-isolated control-plane state';
COMMENT ON TABLE edge.config_revisions IS 'Append-only signed configuration revisions; API verifies signature and monotonic sequence before insert';
COMMENT ON TABLE edge.audit_events IS 'Append-only tenant-scoped audit evidence; UPDATE and DELETE are intentionally not granted by RLS policies';
