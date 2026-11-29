-- Topic PDF checkout orders. Payment intents are created server-side through IZAKHONO PAY.
-- A trusted billing-country verifier is required before market pricing is selected.
-- No customer-facing route may write entitlements; only canonical payment verification may do so.

CREATE TABLE IF NOT EXISTS topic_pdf_checkout_orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES builder_customers(id) ON DELETE CASCADE,
  publication_id TEXT NOT NULL REFERENCES topic_pdf_publications(id),
  market TEXT NOT NULL CHECK(market IN ('south_africa','international')),
  billing_country TEXT NOT NULL CHECK(length(billing_country)=2),
  billing_verification_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  currency TEXT NOT NULL CHECK(currency IN ('ZAR','USD')),
  merchant_slug TEXT NOT NULL,
  intent_id TEXT UNIQUE,
  idempotency_key TEXT NOT NULL,
  checkout_url TEXT,
  payment_reference TEXT UNIQUE,
  payment_provider TEXT,
  status TEXT NOT NULL CHECK(status IN ('creating','requires_action','paid','failed','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_topic_pdf_checkout_customer ON topic_pdf_checkout_orders(customer_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_topic_pdf_checkout_status ON topic_pdf_checkout_orders(status,updated_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_pdf_checkout_idempotency ON topic_pdf_checkout_orders(customer_id,idempotency_key);

-- Prevent concurrent browser retries from creating multiple payable orders
-- for the same customer/product. Failed and cancelled attempts release the slot.
CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_pdf_one_pending_order_per_product
  ON topic_pdf_checkout_orders(customer_id,publication_id)
  WHERE status IN ('creating','requires_action');
