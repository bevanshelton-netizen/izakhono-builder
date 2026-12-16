-- IZAKHONO EDGE DNS ownership proof lifecycle.
-- Challenge issuance is informational: it returns a TXT record for the tenant
-- to publish at their DNS provider. This migration never changes public DNS.

CREATE TABLE IF NOT EXISTS edge.zone_ownership_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  zone_id uuid NOT NULL,
  record_name text NOT NULL CHECK (length(record_name) BETWEEN 3 AND 253),
  token_sha256 char(64) NOT NULL CHECK (token_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','expired','superseded')),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES edge.zones(tenant_id, id),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_pending_zone_ownership_challenge
  ON edge.zone_ownership_challenges(tenant_id, zone_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS zone_ownership_challenge_expiry_idx
  ON edge.zone_ownership_challenges(tenant_id, expires_at);

ALTER TABLE edge.zone_ownership_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE edge.zone_ownership_challenges FORCE ROW LEVEL SECURITY;

CREATE POLICY zone_challenges_tenant_select ON edge.zone_ownership_challenges
  FOR SELECT USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY zone_challenges_tenant_insert ON edge.zone_ownership_challenges
  FOR INSERT WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

CREATE POLICY zone_challenges_tenant_update ON edge.zone_ownership_challenges
  FOR UPDATE USING (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('izakhono.tenant_id', true), '')::uuid);

COMMENT ON TABLE edge.zone_ownership_challenges IS
  'Short-lived, single-use DNS TXT ownership challenges; only token hashes are stored.';
