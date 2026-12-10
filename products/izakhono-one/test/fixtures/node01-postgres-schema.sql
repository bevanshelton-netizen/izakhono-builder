-- Disposable PostgreSQL fixture mirroring the metadata-verified live NODE01 tables.
-- Test-only database. Never run against the connected Supabase production project.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticator') THEN CREATE ROLE authenticator NOLOGIN; END IF;
END $$;

CREATE SCHEMA one;
GRANT USAGE ON SCHEMA one TO service_role;

CREATE SCHEMA auth;
CREATE TABLE auth.sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  not_after timestamptz,
  refreshed_at timestamp
);
REVOKE ALL ON TABLE auth.sessions FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE one.node_registry (
  node_id text PRIMARY KEY,
  environment text NOT NULL DEFAULT 'production',
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  runtime_version text NOT NULL DEFAULT 'unknown',
  state text NOT NULL DEFAULT 'discovered',
  health text NOT NULL DEFAULT 'unknown',
  last_seen_at timestamptz,
  revision text,
  security_posture text NOT NULL DEFAULT 'unknown',
  registered_at timestamptz,
  desired_workload jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE one.node_registry ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON one.node_registry TO service_role;

CREATE TABLE one.node_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id text NOT NULL,
  event_type text NOT NULL,
  correlation_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE one.node_events ENABLE ROW LEVEL SECURITY;
GRANT INSERT, SELECT ON one.node_events TO service_role;
