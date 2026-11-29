-- Additive, transaction-safe SUPER CLOUD persistence and tenant membership foundation.
-- Apply only to a disposable/test database until separately reviewed and approved.

BEGIN;

-- Add a composite key so project membership and job references cannot cross tenants.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cloud_projects_id_tenant_unique'
  ) THEN
    ALTER TABLE cloud_projects ADD CONSTRAINT cloud_projects_id_tenant_unique UNIQUE (id, tenant_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS cloud_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','operator','developer','reader','billing')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, principal_id),
  UNIQUE (id, tenant_id)
);

CREATE TABLE IF NOT EXISTS cloud_membership_projects (
  membership_id UUID NOT NULL,
  tenant_id UUID NOT NULL,
  project_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, project_id),
  FOREIGN KEY (membership_id, tenant_id)
    REFERENCES cloud_memberships(id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cloud_idempotency_keys (
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 200),
  request_hash CHAR(64) NOT NULL,
  response_status INTEGER,
  response_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours'),
  PRIMARY KEY (tenant_id, idempotency_key),
  CHECK ((response_status IS NULL) = (response_json IS NULL))
);

CREATE TABLE IF NOT EXISTS cloud_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  project_id UUID,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','leased','running','succeeded','failed','cancelled')),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_json JSONB,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_owner TEXT,
  lease_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE,
  CHECK (
    (status IN ('leased','running') AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status NOT IN ('leased','running') AND lease_owner IS NULL AND lease_expires_at IS NULL)
  ),
  CHECK (attempt_count <= max_attempts)
);

CREATE TABLE IF NOT EXISTS cloud_job_attempts (
  id BIGSERIAL PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES cloud_jobs(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  worker_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started','succeeded','failed','timed_out')),
  error_code TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  UNIQUE (job_id, attempt_number)
);

CREATE TABLE IF NOT EXISTS cloud_policy_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  project_id UUID,
  actor_principal_id TEXT NOT NULL,
  action TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('allow','deny','require_approval')),
  policy_version TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cloud_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  project_id UUID,
  resource_type TEXT NOT NULL,
  resource_id UUID NOT NULL,
  requested_by TEXT NOT NULL,
  approved_by TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired','cancelled')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE,
  CHECK (approved_by IS NULL OR approved_by <> requested_by)
);

CREATE TABLE IF NOT EXISTS cloud_quota_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  project_id UUID,
  resource_kind TEXT NOT NULL,
  quantity NUMERIC(24,6) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','committed','released','expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cloud_cost_estimates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  project_id UUID,
  currency CHAR(3) NOT NULL,
  amount NUMERIC(20,6) NOT NULL CHECK (amount >= 0),
  pricing_version TEXT NOT NULL,
  valid_until TIMESTAMPTZ NOT NULL,
  estimate_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cloud_provider_bindings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES cloud_tenants(id) ON DELETE CASCADE,
  project_id UUID,
  resource_kind TEXT NOT NULL,
  resource_id UUID NOT NULL,
  adapter_key TEXT NOT NULL,
  provider_resource_id TEXT NOT NULL,
  region_slug TEXT,
  observed_at TIMESTAMPTZ,
  binding_status TEXT NOT NULL DEFAULT 'unverified' CHECK (binding_status IN ('unverified','active','drifted','detached')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (adapter_key, provider_resource_id),
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cloud_inventory_observations (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID REFERENCES cloud_tenants(id) ON DELETE SET NULL,
  adapter_key TEXT NOT NULL,
  provider_resource_id TEXT NOT NULL,
  observed_kind TEXT NOT NULL,
  observed_state TEXT NOT NULL,
  observation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure domains cannot point at a project belonging to a different tenant.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cloud_domains_project_tenant_fk'
  ) THEN
    ALTER TABLE cloud_domains ADD CONSTRAINT cloud_domains_project_tenant_fk
      FOREIGN KEY (project_id, tenant_id)
      REFERENCES cloud_projects(id, tenant_id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS cloud_audit_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID REFERENCES cloud_tenants(id) ON DELETE SET NULL,
  project_id UUID,
  actor_principal_id TEXT,
  action TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('success','denied','failure','pending')),
  correlation_id TEXT,
  idempotency_key TEXT,
  evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, tenant_id)
    REFERENCES cloud_projects(id, tenant_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS cloud_memberships_principal_idx ON cloud_memberships(principal_id, tenant_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS cloud_jobs_ready_idx ON cloud_jobs(available_at, created_at) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS cloud_jobs_lease_idx ON cloud_jobs(lease_expires_at) WHERE status IN ('leased','running');
CREATE INDEX IF NOT EXISTS cloud_audit_tenant_idx ON cloud_audit_events(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cloud_policy_tenant_idx ON cloud_policy_decisions(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cloud_provider_resource_idx ON cloud_provider_bindings(tenant_id, resource_id);

-- Application roles should receive INSERT/SELECT only on audit events; no UPDATE/DELETE.
CREATE OR REPLACE FUNCTION cloud_reject_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'cloud_audit_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS cloud_audit_events_no_mutation ON cloud_audit_events;
CREATE TRIGGER cloud_audit_events_no_mutation
BEFORE UPDATE OR DELETE ON cloud_audit_events
FOR EACH ROW EXECUTE FUNCTION cloud_reject_audit_mutation();

COMMIT;
