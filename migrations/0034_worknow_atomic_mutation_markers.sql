-- WORKNOW mutation markers make each successful state change auditable exactly once.
-- This migration is additive and is NOT applied to the remote D1 database here.
ALTER TABLE worknow_applications ADD COLUMN last_mutation_request_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_worknow_audit_request_action
  ON worknow_audit_events(tenant_id, request_id, action);
