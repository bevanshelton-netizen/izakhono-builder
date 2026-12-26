-- FORTRESS authoritative HOST acceptance evidence.
-- Apply with a non-owner runtime role; table owners and superusers bypass RLS.
CREATE TABLE IF NOT EXISTS fortress_acceptance_evidence (
  tenant_id TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  provisioning_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('https','dns','content','mail')),
  verified_at TIMESTAMPTZ NOT NULL,
  issuer TEXT NOT NULL,
  evidence_digest CHAR(64) NOT NULL CHECK (evidence_digest ~ '^[a-fA-F0-9]{64}$'),
  signature TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('verified')),
  recorded_by TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  record_digest CHAR(64) NOT NULL CHECK (record_digest ~ '^[a-fA-F0-9]{64}$'),
  PRIMARY KEY (tenant_id, evidence_ref),
  UNIQUE (tenant_id, provisioning_id, domain, channel, evidence_ref)
);
CREATE INDEX IF NOT EXISTS fortress_acceptance_scope_idx
  ON fortress_acceptance_evidence (tenant_id, provisioning_id, domain, channel);

CREATE TABLE IF NOT EXISTS fortress_acceptance_audit_events (
  audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  provisioning_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  channel TEXT NOT NULL,
  record_digest CHAR(64) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS fortress_acceptance_audit_scope_idx
  ON fortress_acceptance_audit_events (tenant_id, provisioning_id, occurred_at, audit_id);

CREATE OR REPLACE FUNCTION fortress_reject_acceptance_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FORTRESS acceptance evidence and audit records are append-only';
END;
$$;
DROP TRIGGER IF EXISTS fortress_acceptance_evidence_immutable ON fortress_acceptance_evidence;
CREATE TRIGGER fortress_acceptance_evidence_immutable
  BEFORE UPDATE OR DELETE ON fortress_acceptance_evidence
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_acceptance_mutation();
DROP TRIGGER IF EXISTS fortress_acceptance_audit_immutable ON fortress_acceptance_audit_events;
CREATE TRIGGER fortress_acceptance_audit_immutable
  BEFORE UPDATE OR DELETE ON fortress_acceptance_audit_events
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_acceptance_mutation();

ALTER TABLE fortress_acceptance_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_acceptance_evidence FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fortress_acceptance_evidence_tenant_policy ON fortress_acceptance_evidence;
CREATE POLICY fortress_acceptance_evidence_tenant_policy ON fortress_acceptance_evidence
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE fortress_acceptance_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_acceptance_audit_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fortress_acceptance_audit_tenant_policy ON fortress_acceptance_audit_events;
CREATE POLICY fortress_acceptance_audit_tenant_policy ON fortress_acceptance_audit_events
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Grant only the required operations to a separately provisioned runtime role.
-- Replace fortress_runtime with the actual role name during controlled deployment.
