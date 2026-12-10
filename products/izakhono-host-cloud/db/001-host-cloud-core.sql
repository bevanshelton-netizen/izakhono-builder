-- IZAKHONO HOST CLOUD core schema (PostgreSQL)
-- Apply only through reviewed migrations in a configured environment.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS ihc_organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 160),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ihc_memberships (
  organisation_id uuid NOT NULL REFERENCES ihc_organisations(id),
  subject_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','admin','operator','billing','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, subject_id)
);

CREATE TABLE IF NOT EXISTS ihc_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES ihc_organisations(id),
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
  environment text NOT NULL DEFAULT 'development' CHECK (environment IN ('development','staging','production')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, name)
);

CREATE TABLE IF NOT EXISTS ihc_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES ihc_organisations(id),
  project_id uuid NOT NULL REFERENCES ihc_projects(id),
  kind text NOT NULL,
  display_name text NOT NULL,
  provider_key text NOT NULL,
  provider_resource_id text,
  region_key text,
  desired_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  observed_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  lifecycle_state text NOT NULL DEFAULT 'pending'
    CHECK (lifecycle_state IN ('pending','provisioning','active','stopped','deleting','deleted','error')),
  labels jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS ihc_resources_project_idx ON ihc_resources(project_id, lifecycle_state);
CREATE INDEX IF NOT EXISTS ihc_resources_provider_idx ON ihc_resources(provider_key, provider_resource_id);

CREATE TABLE IF NOT EXISTS ihc_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES ihc_organisations(id),
  project_id uuid NOT NULL REFERENCES ihc_projects(id),
  resource_id uuid REFERENCES ihc_resources(id),
  operation text NOT NULL,
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','running','succeeded','failed','cancelled')),
  idempotency_key text NOT NULL,
  request_payload jsonb NOT NULL,
  result_payload jsonb,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  UNIQUE (organisation_id, project_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS ihc_jobs_queue_idx ON ihc_jobs(state, created_at);

CREATE TABLE IF NOT EXISTS ihc_cost_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES ihc_organisations(id),
  project_id uuid NOT NULL REFERENCES ihc_projects(id),
  subject_id text NOT NULL,
  amount numeric(14,4) NOT NULL CHECK (amount >= 0),
  currency char(3) NOT NULL,
  billing_period text NOT NULL,
  quote_digest text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE (id, organisation_id, project_id)
);

CREATE TABLE IF NOT EXISTS ihc_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES ihc_organisations(id),
  project_id uuid NOT NULL REFERENCES ihc_projects(id),
  resource_id uuid REFERENCES ihc_resources(id),
  event_type text NOT NULL,
  quantity numeric(20,6) NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL,
  source_event_key text NOT NULL UNIQUE,
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ihc_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid REFERENCES ihc_organisations(id),
  project_id uuid REFERENCES ihc_projects(id),
  actor_subject text NOT NULL,
  action text NOT NULL,
  target_type text,
  target_id text,
  decision text NOT NULL CHECK (decision IN ('allowed','denied','system')),
  request_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ihc_audit_scope_idx ON ihc_audit_events(organisation_id, occurred_at DESC);

-- Provider secrets are intentionally NOT stored in these application tables.
-- Keep them in FORTRESS / an external KMS-backed secret manager; store references only.
CREATE TABLE IF NOT EXISTS ihc_provider_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL,
  account_label text NOT NULL,
  secret_reference text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz
);
