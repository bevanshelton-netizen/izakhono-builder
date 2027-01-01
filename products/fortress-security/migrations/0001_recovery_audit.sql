-- IZAKHONO FORTRESS recovery audit ledger.
-- Apply only through the approved IZAKHONO PostgreSQL migration process.
CREATE TABLE IF NOT EXISTS fortress_recovery_audit_events (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-fA-F0-9]{24}$'),
  occurred_at TIMESTAMPTZ NOT NULL,
  principal_id TEXT NOT NULL CHECK (char_length(principal_id) BETWEEN 1 AND 256),
  tenant_id TEXT NOT NULL CHECK (char_length(tenant_id) BETWEEN 1 AND 256),
  action TEXT NOT NULL CHECK (action IN ('recovery:read','recovery:request','recovery:approve','recovery:execute')),
  resource TEXT NOT NULL CHECK (char_length(resource) BETWEEN 1 AND 1024),
  outcome TEXT NOT NULL CHECK (outcome IN ('ALLOWED','DENIED')),
  reason TEXT CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 1000),
  evidence_digest TEXT CHECK (evidence_digest IS NULL OR evidence_digest ~ '^[a-fA-F0-9]{64}$'),
  request_id TEXT CHECK (request_id IS NULL OR char_length(request_id) BETWEEN 1 AND 256),
  requester_id TEXT CHECK (requester_id IS NULL OR char_length(requester_id) BETWEEN 1 AND 256),
  approver_id TEXT CHECK (approver_id IS NULL OR char_length(approver_id) BETWEEN 1 AND 256),
  CHECK (
    action <> 'recovery:request' OR outcome <> 'ALLOWED' OR
    (request_id IS NOT NULL AND requester_id IS NOT NULL AND requester_id = principal_id)
  ),
  CHECK (
    action <> 'recovery:approve' OR outcome <> 'ALLOWED' OR
    (request_id IS NOT NULL AND requester_id IS NOT NULL AND approver_id IS NOT NULL
      AND approver_id = principal_id AND requester_id <> approver_id)
  )
);

CREATE INDEX IF NOT EXISTS idx_fortress_recovery_request_lookup
  ON fortress_recovery_audit_events (tenant_id, request_id, resource, requester_id)
  WHERE action = 'recovery:request' AND outcome = 'ALLOWED';

CREATE INDEX IF NOT EXISTS idx_fortress_recovery_approval_lookup
  ON fortress_recovery_audit_events
    (tenant_id, request_id, resource, requester_id, approver_id)
  WHERE action = 'recovery:approve' AND outcome = 'ALLOWED';

CREATE INDEX IF NOT EXISTS idx_fortress_recovery_audit_tenant_time
  ON fortress_recovery_audit_events (tenant_id, occurred_at DESC);

ALTER TABLE fortress_recovery_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_recovery_audit_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fortress_recovery_audit_tenant_scope ON fortress_recovery_audit_events;
CREATE POLICY fortress_recovery_audit_tenant_scope
  ON fortress_recovery_audit_events
  USING (tenant_id = NULLIF(current_setting('app.fortress_tenant_id', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.fortress_tenant_id', true), ''));

CREATE OR REPLACE FUNCTION fortress_recovery_audit_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'FORTRESS recovery audit events are append-only';
END;
$$;

DROP TRIGGER IF EXISTS fortress_recovery_audit_immutable ON fortress_recovery_audit_events;
CREATE TRIGGER fortress_recovery_audit_immutable
  BEFORE UPDATE OR DELETE ON fortress_recovery_audit_events
  FOR EACH ROW EXECUTE FUNCTION fortress_recovery_audit_reject_mutation();

DROP TRIGGER IF EXISTS fortress_recovery_audit_no_truncate ON fortress_recovery_audit_events;
CREATE TRIGGER fortress_recovery_audit_no_truncate
  BEFORE TRUNCATE ON fortress_recovery_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_recovery_audit_reject_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON fortress_recovery_audit_events FROM PUBLIC;

-- Enforce request-before-approval at the database boundary as well as in the
-- application gate. An application role with INSERT cannot forge an approval
-- for a request that was never durably recorded.
CREATE OR REPLACE FUNCTION fortress_recovery_approval_validate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.action = 'recovery:approve' AND NEW.outcome = 'ALLOWED' AND NOT EXISTS (
    SELECT 1 FROM fortress_recovery_audit_events
    WHERE tenant_id = NEW.tenant_id
      AND request_id = NEW.request_id
      AND resource = NEW.resource
      AND requester_id = NEW.requester_id
      AND principal_id = NEW.requester_id
      AND action = 'recovery:request'
      AND outcome = 'ALLOWED'
  ) THEN
    RAISE EXCEPTION 'FORTRESS approval requires an exact persisted recovery request';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS fortress_recovery_approval_requires_request ON fortress_recovery_audit_events;
CREATE TRIGGER fortress_recovery_approval_requires_request
  BEFORE INSERT ON fortress_recovery_audit_events
  FOR EACH ROW EXECUTE FUNCTION fortress_recovery_approval_validate();

-- A successful approval is single-use. The unique scope key makes consumption
-- atomic under concurrent execution attempts; the referenced approval remains immutable.
CREATE TABLE IF NOT EXISTS fortress_recovery_approval_consumptions (
  approval_event_id TEXT NOT NULL REFERENCES fortress_recovery_audit_events(id),
  tenant_id TEXT NOT NULL CHECK (char_length(tenant_id) BETWEEN 1 AND 256),
  request_id TEXT NOT NULL CHECK (char_length(request_id) BETWEEN 1 AND 256),
  resource TEXT NOT NULL CHECK (char_length(resource) BETWEEN 1 AND 1024),
  requester_id TEXT NOT NULL CHECK (char_length(requester_id) BETWEEN 1 AND 256),
  approver_id TEXT NOT NULL CHECK (char_length(approver_id) BETWEEN 1 AND 256),
  consumed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, request_id, resource, requester_id),
  CHECK (requester_id <> approver_id)
);

ALTER TABLE fortress_recovery_approval_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_recovery_approval_consumptions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fortress_recovery_consumption_tenant_scope ON fortress_recovery_approval_consumptions;
CREATE POLICY fortress_recovery_consumption_tenant_scope
  ON fortress_recovery_approval_consumptions
  USING (tenant_id = NULLIF(current_setting('app.fortress_tenant_id', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.fortress_tenant_id', true), ''));

DROP TRIGGER IF EXISTS fortress_recovery_consumption_immutable ON fortress_recovery_approval_consumptions;
CREATE TRIGGER fortress_recovery_consumption_immutable
  BEFORE UPDATE OR DELETE ON fortress_recovery_approval_consumptions
  FOR EACH ROW EXECUTE FUNCTION fortress_recovery_audit_reject_mutation();

DROP TRIGGER IF EXISTS fortress_recovery_consumption_no_truncate ON fortress_recovery_approval_consumptions;
CREATE TRIGGER fortress_recovery_consumption_no_truncate
  BEFORE TRUNCATE ON fortress_recovery_approval_consumptions
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_recovery_audit_reject_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON fortress_recovery_approval_consumptions FROM PUBLIC;

CREATE OR REPLACE FUNCTION fortress_recovery_consumption_validate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM fortress_recovery_audit_events
    WHERE id = NEW.approval_event_id
      AND tenant_id = NEW.tenant_id
      AND request_id = NEW.request_id
      AND resource = NEW.resource
      AND requester_id = NEW.requester_id
      AND approver_id = NEW.approver_id
      AND principal_id = NEW.approver_id
      AND action = 'recovery:approve'
      AND outcome = 'ALLOWED'
  ) THEN
    RAISE EXCEPTION 'FORTRESS approval consumption must reference an exact allowed approval';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS fortress_recovery_consumption_validate_insert ON fortress_recovery_approval_consumptions;
CREATE TRIGGER fortress_recovery_consumption_validate_insert
  BEFORE INSERT ON fortress_recovery_approval_consumptions
  FOR EACH ROW EXECUTE FUNCTION fortress_recovery_consumption_validate();
