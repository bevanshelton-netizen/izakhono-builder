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

-- Migration 0022 originally declared scrypt-v1 as the column default, while
-- the current password implementation writes pbkdf2-sha256 hashes. Preserve
-- the applied migration history and correct only records whose hash proves
-- the actual scheme. The trigger keeps future defaulted records consistent.
UPDATE builder_customers
SET password_scheme='pbkdf2-sha256'
WHERE password_scheme='scrypt-v1' AND password_hash LIKE 'pbkdf2-sha256$%';

CREATE TRIGGER IF NOT EXISTS trg_builder_customer_password_scheme_pbkdf2
AFTER INSERT ON builder_customers
WHEN NEW.password_scheme='scrypt-v1' AND NEW.password_hash LIKE 'pbkdf2-sha256$%'
BEGIN
  UPDATE builder_customers
  SET password_scheme='pbkdf2-sha256'
  WHERE id=NEW.id;
END;
