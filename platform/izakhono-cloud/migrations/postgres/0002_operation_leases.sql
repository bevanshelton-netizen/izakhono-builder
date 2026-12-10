BEGIN;
ALTER TABLE cloud_operations
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  ADD COLUMN IF NOT EXISTS lease_owner TEXT,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error JSONB;
CREATE INDEX IF NOT EXISTS cloud_operations_claim_idx
  ON cloud_operations(status, lease_expires_at, created_at)
  WHERE status IN ('queued','running');
COMMIT;
