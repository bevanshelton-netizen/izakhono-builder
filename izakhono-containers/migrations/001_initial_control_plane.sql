BEGIN;

CREATE TABLE IF NOT EXISTS iz_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS iz_nodes (
  name TEXT PRIMARY KEY,
  region TEXT NOT NULL DEFAULT 'unknown',
  status TEXT NOT NULL DEFAULT 'offline',
  cpu DOUBLE PRECISION NOT NULL DEFAULT 0,
  memory DOUBLE PRECISION NOT NULL DEFAULT 0,
  workloads INTEGER NOT NULL DEFAULT 0,
  last_seen TIMESTAMPTZ,
  credential_hash CHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS iz_nodes_status_last_seen_idx
  ON iz_nodes (status, last_seen DESC);

CREATE TABLE IF NOT EXISTS iz_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  digest TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (name, tag)
);

CREATE TABLE IF NOT EXISTS iz_builds (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  status TEXT NOT NULL,
  duration TEXT,
  commit_ref TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS iz_deployments (
  id UUID PRIMARY KEY,
  app TEXT NOT NULL,
  image TEXT NOT NULL,
  node_name TEXT NOT NULL REFERENCES iz_nodes(name),
  status TEXT NOT NULL,
  url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS iz_deployments_node_status_idx
  ON iz_deployments (node_name, status, created_at DESC);

CREATE TABLE IF NOT EXISTS iz_workloads (
  id UUID PRIMARY KEY,
  deployment_id UUID REFERENCES iz_deployments(id) ON DELETE SET NULL,
  app TEXT NOT NULL,
  image TEXT NOT NULL,
  node_name TEXT NOT NULL REFERENCES iz_nodes(name),
  port INTEGER,
  status TEXT NOT NULL CHECK (status IN ('queued','claimed','running','succeeded','failed')),
  container_id TEXT,
  container_name TEXT,
  error TEXT,
  claimed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS iz_workloads_node_status_created_idx
  ON iz_workloads (node_name, status, created_at);

CREATE TABLE IF NOT EXISTS iz_audit_events (
  sequence BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  outcome TEXT NOT NULL,
  previous_hash CHAR(64) NOT NULL,
  event_hash CHAR(64) NOT NULL UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS iz_audit_events_occurred_at_idx
  ON iz_audit_events (occurred_at DESC);

INSERT INTO iz_schema_migrations (version)
VALUES ('001_initial_control_plane')
ON CONFLICT (version) DO NOTHING;

COMMIT;
