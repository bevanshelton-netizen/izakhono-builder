CREATE TABLE IF NOT EXISTS edge_domains (
  id TEXT PRIMARY KEY,
  hostname TEXT NOT NULL UNIQUE,
  tenant_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','VERIFIED','ACTIVE','PAUSED','FAILED')),
  dns_provider TEXT NOT NULL DEFAULT 'IZAKHONO',
  tls_status TEXT NOT NULL DEFAULT 'NOT_ISSUED' CHECK(tls_status IN ('NOT_ISSUED','PENDING','ACTIVE','EXPIRING','FAILED')),
  verification_json JSONB,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS edge_routes (
  id TEXT PRIMARY KEY,
  domain_id TEXT NOT NULL REFERENCES edge_domains(id),
  origin_url TEXT NOT NULL,
  origin_host_header TEXT,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  health_status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK(health_status IN ('UNKNOWN','HEALTHY','DEGRADED','DOWN')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS edge_routes_domain_idx ON edge_routes(domain_id,enabled);
CREATE TABLE IF NOT EXISTS edge_policies (
  id TEXT PRIMARY KEY,
  domain_id TEXT REFERENCES edge_domains(id),
  policy_type TEXT NOT NULL CHECK(policy_type IN ('RATE_LIMIT','IP_ALLOW_DENY','METHODS','PATH_RULES','SECURITY_HEADERS','GEO_RULES','ORIGIN_LOCK')),
  config_json JSONB NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS edge_policies_domain_idx ON edge_policies(domain_id,enabled);
CREATE TABLE IF NOT EXISTS edge_rate_counters (
  policy_id TEXT NOT NULL REFERENCES edge_policies(id),
  bucket_key TEXT NOT NULL,
  request_count BIGINT NOT NULL CHECK(request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY(policy_id,bucket_key)
);
CREATE TABLE IF NOT EXISTS edge_health_checks (
  id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL REFERENCES edge_routes(id),
  checked_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('HEALTHY','DEGRADED','DOWN')),
  latency_ms INTEGER,
  status_code INTEGER,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS edge_health_route_idx ON edge_health_checks(route_id,checked_at);
CREATE TABLE IF NOT EXISTS edge_incidents (
  id TEXT PRIMARY KEY,
  domain_id TEXT REFERENCES edge_domains(id),
  severity TEXT NOT NULL CHECK(severity IN ('INFO','LOW','MEDIUM','HIGH','CRITICAL')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED','RESOLVED')),
  summary TEXT NOT NULL,
  details_json JSONB,
  created_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS edge_audit_events (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json JSONB NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS edge_audit_time_idx ON edge_audit_events(occurred_at);
CREATE OR REPLACE FUNCTION edge_reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'EDGE audit events are append-only'; END;
$$;
DROP TRIGGER IF EXISTS edge_audit_no_update ON edge_audit_events;
CREATE TRIGGER edge_audit_no_update BEFORE UPDATE OR DELETE ON edge_audit_events FOR EACH ROW EXECUTE FUNCTION edge_reject_audit_mutation();
