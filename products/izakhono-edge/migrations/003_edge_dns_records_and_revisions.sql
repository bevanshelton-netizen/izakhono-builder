-- IZAKHONO EDGE tenant-scoped DNS records and immutable signed zone revisions.
CREATE TABLE IF NOT EXISTS edge.zone_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  zone_id uuid NOT NULL,
  record_key char(64) NOT NULL CHECK (record_key ~ '^[a-f0-9]{64}$'),
  record_type text NOT NULL CHECK (record_type IN ('A','AAAA','CNAME','MX','TXT','NS','CAA','SRV')),
  record_name text NOT NULL CHECK (length(record_name) BETWEEN 1 AND 253),
  record_data jsonb NOT NULL CHECK (jsonb_typeof(record_data) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES edge.zones(tenant_id, id),
  UNIQUE (tenant_id, zone_id, record_key)
);
CREATE INDEX IF NOT EXISTS zone_records_lookup_idx
  ON edge.zone_records(tenant_id, zone_id, record_name, record_type);

CREATE TABLE IF NOT EXISTS edge.zone_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  zone_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  serial bigint NOT NULL CHECK (serial BETWEEN 1 AND 4294967295),
  zone_bundle jsonb NOT NULL CHECK (jsonb_typeof(zone_bundle) = 'object'),
  digest_sha256 char(64) NOT NULL CHECK (digest_sha256 ~ '^[a-f0-9]{64}$'),
  signature text NOT NULL CHECK (length(signature) BETWEEN 16 AND 2048),
  signing_key_id text NOT NULL CHECK (length(signing_key_id) BETWEEN 1 AND 128),
  ownership_challenge_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES edge.zones(tenant_id, id),
  FOREIGN KEY (tenant_id, ownership_challenge_id) REFERENCES edge.zone_ownership_challenges(tenant_id, id),
  UNIQUE (tenant_id, zone_id, revision),
  UNIQUE (tenant_id, zone_id, serial)
);
CREATE INDEX IF NOT EXISTS zone_revisions_latest_idx
  ON edge.zone_revisions(tenant_id, zone_id, revision DESC);

CREATE TABLE IF NOT EXISTS edge.zone_activation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  zone_id uuid NOT NULL,
  revision bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('activated','rejected','failed','rolled_back')),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence) = 'object'),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id text NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 160),
  FOREIGN KEY (tenant_id, zone_id, revision)
    REFERENCES edge.zone_revisions(tenant_id, zone_id, revision)
);

ALTER TABLE edge.zone_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.zone_records FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.zone_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.zone_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE edge.zone_activation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.zone_activation_events FORCE ROW LEVEL SECURITY;

CREATE POLICY zone_records_tenant_isolation ON edge.zone_records
  USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);
CREATE POLICY zone_revisions_tenant_select ON edge.zone_revisions
  FOR SELECT USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);
CREATE POLICY zone_revisions_tenant_insert ON edge.zone_revisions
  FOR INSERT WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);
CREATE POLICY zone_activation_tenant_select ON edge.zone_activation_events
  FOR SELECT USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);
CREATE POLICY zone_activation_tenant_insert ON edge.zone_activation_events
  FOR INSERT WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

COMMENT ON TABLE edge.zone_records IS 'Tenant-scoped DNS record source of truth; each change is validated before persistence.';
COMMENT ON TABLE edge.zone_revisions IS 'Append-only signed zone bundles, tied to a verified single-use ownership challenge.';
COMMENT ON TABLE edge.zone_activation_events IS 'Append-only local/secondary/public DNS activation evidence; local primary activation is not public delegation proof.';
