-- Disposable PostgreSQL fixture only. Never run against a production database.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA one;
GRANT USAGE ON SCHEMA one TO service_role;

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
CREATE TABLE one.node_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id text NOT NULL,
  event_type text NOT NULL,
  correlation_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO one.node_registry(node_id) VALUES ('NODE01');
GRANT SELECT, UPDATE ON one.node_registry TO service_role;
GRANT INSERT, SELECT ON one.node_events TO service_role;
