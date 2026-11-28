-- Prevent duplicate success audit entries for the same tenant, request and action.
-- The D1 batch's conditional audit INSERT uses changes() from the preceding mutation.
CREATE UNIQUE INDEX IF NOT EXISTS idx_worknow_audit_request_action
  ON worknow_audit_events(tenant_id, request_id, action);
