PRAGMA foreign_keys = ON;

-- Merchant API keys are generated once; only their SHA-256 hashes are stored.
-- This migration is additive and safe for sandbox databases where migration
-- 0017 was already recorded before its missing table was discovered.
CREATE TABLE IF NOT EXISTS pay_api_keys (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT 'Primary API key',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT,
  FOREIGN KEY (merchant_id) REFERENCES pay_merchants(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_pay_api_keys_merchant_status
  ON pay_api_keys(merchant_id,status);
CREATE INDEX IF NOT EXISTS idx_pay_api_keys_merchant_created
  ON pay_api_keys(merchant_id,created_at DESC);

CREATE TABLE IF NOT EXISTS pay_auth_events (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  key_id TEXT,
  event_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (merchant_id) REFERENCES pay_merchants(id) ON DELETE RESTRICT,
  FOREIGN KEY (key_id) REFERENCES pay_api_keys(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_pay_auth_events_merchant_created
  ON pay_auth_events(merchant_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pay_auth_events_key_created
  ON pay_auth_events(key_id,created_at DESC);
