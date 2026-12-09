ALTER TABLE dm_payment_links ADD COLUMN provider_status TEXT;
ALTER TABLE dm_payment_links ADD COLUMN provider_amount_cents INTEGER;
ALTER TABLE dm_payment_links ADD COLUMN provider_verified_at TEXT;
CREATE INDEX IF NOT EXISTS dm_payment_links_provider_status_idx ON dm_payment_links(provider_status,provider_verified_at);