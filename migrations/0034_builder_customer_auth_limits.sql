-- Durable, privacy-preserving sign-in throttling for Builder customer sessions.
-- The key is a SHA-256 digest of normalized email + trusted edge client address.
CREATE TABLE IF NOT EXISTS builder_customer_auth_limits (
  key_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_builder_customer_auth_limits_updated
  ON builder_customer_auth_limits(updated_at);
