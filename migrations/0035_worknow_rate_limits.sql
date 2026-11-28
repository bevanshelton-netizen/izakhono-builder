-- WORKNOW per-candidate application submission throttling.
-- The bucket key is an internal customer subject; no raw IP address is persisted.
CREATE TABLE IF NOT EXISTS worknow_rate_limit_buckets (
  scope_key TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  request_count INTEGER NOT NULL CHECK(request_count >= 0),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_worknow_rate_limit_updated
  ON worknow_rate_limit_buckets(updated_at);
