-- IZAKHONO CLOUD control-plane schema v1
-- PostgreSQL 17+. Apply only to an explicitly approved development database.
-- This migration creates schema objects only; it does not create cloud resources.

CREATE TABLE IF NOT EXISTS cloud_organizations (
  id text PRIMARY KEY,
  legal_name text NOT NULL,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cloud_projects (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_regions (
  id text PRIMARY KEY,
  display_name text NOT NULL,
  country_code char(2) NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','private_preview','available','maintenance','retired')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cloud_zones (
  id text PRIMARY KEY,
  region_id text NOT NULL REFERENCES cloud_regions(id),
  display_name text NOT NULL,
  failure_domain text,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','private_preview','available','maintenance','retired')),
  UNIQUE (region_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_capacity_inventory (
  id text PRIMARY KEY,
  provider text NOT NULL,
  provider_cluster_ref text,
  provider_node_ref text NOT NULL,
  region_id text NOT NULL REFERENCES cloud_regions(id),
  zone_id text NOT NULL REFERENCES cloud_zones(id),
  owner_entity text NOT NULL,
  administrative_authority_verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  health_status text NOT NULL DEFAULT 'unknown' CHECK (health_status IN ('unknown','healthy','degraded','maintenance','offline')),
  total_vcpu integer NOT NULL DEFAULT 0 CHECK (total_vcpu >= 0),
  available_vcpu integer NOT NULL DEFAULT 0 CHECK (available_vcpu >= 0),
  total_memory_mib bigint NOT NULL DEFAULT 0 CHECK (total_memory_mib >= 0),
  available_memory_mib bigint NOT NULL DEFAULT 0 CHECK (available_memory_mib >= 0),
  total_storage_gib bigint NOT NULL DEFAULT 0 CHECK (total_storage_gib >= 0),
  available_storage_gib bigint NOT NULL DEFAULT 0 CHECK (available_storage_gib >= 0),
  network_capacity_mbps integer NOT NULL DEFAULT 0 CHECK (network_capacity_mbps >= 0),
  evidence_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_node_ref)
);

CREATE TABLE IF NOT EXISTS cloud_resources (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  project_id text NOT NULL,
  resource_type text NOT NULL CHECK (resource_type IN ('compute.instance','network.private','network.public-ip','storage.volume','storage.snapshot','storage.object-bucket')),
  name text NOT NULL,
  region_id text NOT NULL REFERENCES cloud_regions(id),
  zone_id text REFERENCES cloud_zones(id),
  logical_node_id text,
  identity_type text,
  runtime_host text,
  runtime_host_is_separate boolean NOT NULL DEFAULT true,
  desired_spec jsonb NOT NULL,
  provider text,
  provider_resource_id text,
  provider_binding jsonb NOT NULL DEFAULT '{}'::jsonb,
  lifecycle_state text NOT NULL DEFAULT 'planned' CHECK (lifecycle_state IN ('planned','queued','provisioning','running','stopped','deleting','deleted','failed','unknown')),
  public_live boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (logical_node_id IS NULL OR logical_node_id ~ '^NODE[0-9]{2,}$'),
  CHECK (logical_node_id IS NULL OR identity_type = 'software-runtime'),
  CHECK (runtime_host_is_separate = true),
  CHECK (public_live = false OR lifecycle_state = 'running'),
  FOREIGN KEY (organization_id, project_id) REFERENCES cloud_projects(organization_id, id),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_jobs (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  project_id text,
  resource_id text,
  operation text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting_provider','configuring','succeeded','failed','cancelled')),
  idempotency_key text NOT NULL,
  request_hash char(64) NOT NULL,
  approval_ref text,
  provider_task_ref text,
  provider_resource_id text,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  result_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, idempotency_key),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES cloud_projects(organization_id, id),
  FOREIGN KEY (organization_id, resource_id) REFERENCES cloud_resources(organization_id, id)
);



CREATE TABLE IF NOT EXISTS cloud_capacity_reservations (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  job_id text NOT NULL,
  capacity_id text NOT NULL REFERENCES cloud_capacity_inventory(id),
  vcpu integer NOT NULL CHECK (vcpu > 0),
  memory_mib bigint NOT NULL CHECK (memory_mib > 0),
  disk_gib bigint NOT NULL CHECK (disk_gib > 0),
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held','committed','released','expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, job_id),
  FOREIGN KEY (organization_id, job_id) REFERENCES cloud_jobs(organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_job_events (
  id bigserial PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  job_id text NOT NULL,
  from_state text,
  to_state text NOT NULL,
  event_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, job_id) REFERENCES cloud_jobs(organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_resource_events (
  id bigserial PRIMARY KEY,
  resource_id text NOT NULL,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  event_type text NOT NULL,
  from_state text,
  to_state text,
  evidence_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, resource_id) REFERENCES cloud_resources(organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_usage_events (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  project_id text NOT NULL,
  resource_id text,
  meter text NOT NULL,
  quantity numeric(24,8) NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL,
  source_event_id text NOT NULL,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  dimensions jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (organization_id, source_event_id),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES cloud_projects(organization_id, id),
  FOREIGN KEY (organization_id, resource_id) REFERENCES cloud_resources(organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_price_books (
  id text PRIMARY KEY,
  version text NOT NULL UNIQUE,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  effective_from timestamptz NOT NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cloud_price_items (
  id text PRIMARY KEY,
  price_book_id text NOT NULL REFERENCES cloud_price_books(id),
  meter text NOT NULL,
  unit text NOT NULL,
  unit_price_minor numeric(24,8) NOT NULL CHECK (unit_price_minor >= 0),
  UNIQUE (price_book_id, meter, unit)
);

CREATE TABLE IF NOT EXISTS cloud_invoices (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  project_id text,
  invoice_number text NOT NULL UNIQUE,
  currency char(3) NOT NULL,
  subtotal_minor bigint NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
  tax_minor bigint NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  total_minor bigint NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','issued','paid','void','overdue')),
  issued_at timestamptz,
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES cloud_projects(organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_invoice_lines (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES cloud_organizations(id),
  invoice_id text NOT NULL,
  usage_event_id text,
  description text NOT NULL,
  quantity numeric(24,8) NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL,
  unit_price_minor numeric(24,8) NOT NULL CHECK (unit_price_minor >= 0),
  amount_minor numeric(24,8) NOT NULL CHECK (amount_minor >= 0),
  FOREIGN KEY (organization_id, invoice_id) REFERENCES cloud_invoices(organization_id, id),
  FOREIGN KEY (organization_id, usage_event_id) REFERENCES cloud_usage_events(organization_id, id)
);

CREATE TABLE IF NOT EXISTS cloud_audit_events (
  id bigserial PRIMARY KEY,
  organization_id text REFERENCES cloud_organizations(id),
  actor_type text NOT NULL,
  actor_id text,
  action text NOT NULL,
  target_type text,
  target_id text,
  outcome text NOT NULL CHECK (outcome IN ('allowed','denied','succeeded','failed')),
  detail_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cloud_resources_org_project_idx ON cloud_resources(organization_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cloud_jobs_status_created_idx ON cloud_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS cloud_usage_org_time_idx ON cloud_usage_events(organization_id, occurred_at);
CREATE INDEX IF NOT EXISTS cloud_audit_org_time_idx ON cloud_audit_events(organization_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS cloud_capacity_zone_health_idx ON cloud_capacity_inventory(region_id, zone_id, health_status, verified_at DESC);

-- Tenant-scoped tables use the transaction-local app.tenant_id set by the authenticated API.
ALTER TABLE cloud_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_job_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_capacity_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_resource_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cloud_organizations_tenant_isolation ON cloud_organizations;
CREATE POLICY cloud_organizations_tenant_isolation ON cloud_organizations
  USING (id = current_setting('app.tenant_id', true))
  WITH CHECK (id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_projects_tenant_isolation ON cloud_projects;
CREATE POLICY cloud_projects_tenant_isolation ON cloud_projects
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_resources_tenant_isolation ON cloud_resources;
CREATE POLICY cloud_resources_tenant_isolation ON cloud_resources
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_jobs_tenant_isolation ON cloud_jobs;
CREATE POLICY cloud_jobs_tenant_isolation ON cloud_jobs
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_capacity_reservations_tenant_isolation ON cloud_capacity_reservations;
CREATE POLICY cloud_capacity_reservations_tenant_isolation ON cloud_capacity_reservations
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_job_events_tenant_isolation ON cloud_job_events;
CREATE POLICY cloud_job_events_tenant_isolation ON cloud_job_events
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_resource_events_tenant_isolation ON cloud_resource_events;
CREATE POLICY cloud_resource_events_tenant_isolation ON cloud_resource_events
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_usage_events_tenant_isolation ON cloud_usage_events;
CREATE POLICY cloud_usage_events_tenant_isolation ON cloud_usage_events
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_invoices_tenant_isolation ON cloud_invoices;
CREATE POLICY cloud_invoices_tenant_isolation ON cloud_invoices
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_audit_events_tenant_isolation ON cloud_audit_events;
CREATE POLICY cloud_audit_events_tenant_isolation ON cloud_audit_events
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS cloud_invoice_lines_tenant_isolation ON cloud_invoice_lines;
CREATE POLICY cloud_invoice_lines_tenant_isolation ON cloud_invoice_lines
  USING (organization_id = current_setting('app.tenant_id', true))
  WITH CHECK (organization_id = current_setting('app.tenant_id', true));
