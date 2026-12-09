PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS dm_suppliers (
  id TEXT PRIMARY KEY, legal_name TEXT NOT NULL, registration_number TEXT, country TEXT NOT NULL,
  contact_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT, website TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','VERIFIED','REJECTED','SUSPENDED')),
  token_hash TEXT NOT NULL, privacy_notice_version TEXT NOT NULL, privacy_consent_at TEXT NOT NULL, created_at TEXT NOT NULL, verified_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS dm_suppliers_email_uq ON dm_suppliers(lower(email));

CREATE TABLE IF NOT EXISTS dm_buyers (
  id TEXT PRIMARY KEY, organisation TEXT NOT NULL, country TEXT NOT NULL, sector TEXT NOT NULL,
  contact_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT, budget_min_zar INTEGER,
  budget_max_zar INTEGER, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','VERIFIED','REJECTED','SUSPENDED')),
  token_hash TEXT NOT NULL, privacy_notice_version TEXT NOT NULL, privacy_consent_at TEXT NOT NULL, created_at TEXT NOT NULL, verified_at TEXT,
  CHECK(budget_min_zar IS NULL OR budget_min_zar >= 0),
  CHECK(budget_max_zar IS NULL OR budget_max_zar >= 0),
  CHECK(budget_min_zar IS NULL OR budget_max_zar IS NULL OR budget_max_zar >= budget_min_zar)
);
CREATE UNIQUE INDEX IF NOT EXISTS dm_buyers_email_uq ON dm_buyers(lower(email));

CREATE TABLE IF NOT EXISTS dm_listings (
  id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES dm_suppliers(id),
  title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
  condition TEXT NOT NULL DEFAULT 'NEW', country TEXT NOT NULL, location TEXT,
  asking_price_zar INTEGER NOT NULL CHECK(asking_price_zar >= 100000),
  currency TEXT NOT NULL DEFAULT 'ZAR', source_url TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACTIVE','PAUSED','SOLD','REJECTED')),
  availability_checked_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_listings_category_status_idx ON dm_listings(category,status);
CREATE INDEX IF NOT EXISTS dm_listings_country_status_idx ON dm_listings(country,status);

CREATE TABLE IF NOT EXISTS dm_demands (
  id TEXT PRIMARY KEY, buyer_id TEXT NOT NULL REFERENCES dm_buyers(id),
  title TEXT NOT NULL, category TEXT NOT NULL, specifications TEXT NOT NULL,
  country TEXT NOT NULL, delivery_location TEXT, budget_min_zar INTEGER, budget_max_zar INTEGER,
  currency TEXT NOT NULL DEFAULT 'ZAR', needed_by TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','MATCHED','CLOSED','WITHDRAWN')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_demands_category_status_idx ON dm_demands(category,status);

CREATE TABLE IF NOT EXISTS dm_matches (
  id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES dm_listings(id),
  demand_id TEXT NOT NULL REFERENCES dm_demands(id), score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
  rationale_json TEXT NOT NULL CHECK(json_valid(rationale_json)),
  status TEXT NOT NULL DEFAULT 'REVIEW' CHECK(status IN ('REVIEW','QUALIFIED','DECLINED','DEAL_CREATED')),
  created_at TEXT NOT NULL, UNIQUE(listing_id,demand_id)
);

CREATE TABLE IF NOT EXISTS dm_deals (
  id TEXT PRIMARY KEY, match_id TEXT NOT NULL UNIQUE REFERENCES dm_matches(id),
  listing_id TEXT NOT NULL REFERENCES dm_listings(id), demand_id TEXT NOT NULL REFERENCES dm_demands(id),
  seller_id TEXT NOT NULL REFERENCES dm_suppliers(id), buyer_id TEXT NOT NULL REFERENCES dm_buyers(id),
  estimated_value_zar INTEGER NOT NULL CHECK(estimated_value_zar >= 100000),
  actual_value_zar INTEGER, commission_rate_bps INTEGER NOT NULL CHECK(commission_rate_bps BETWEEN 100 AND 2000),
  commission_payer TEXT NOT NULL CHECK(commission_payer IN ('SELLER','BUYER')),
  commission_due_zar INTEGER, status TEXT NOT NULL DEFAULT 'PROTECTED' CHECK(status IN ('PROTECTED','INTRODUCED','NEGOTIATING','WON','LOST','CANCELLED')),
  seller_mandate_ref TEXT NOT NULL, buyer_ack_ref TEXT NOT NULL,
  seller_mandate_verified INTEGER NOT NULL CHECK(seller_mandate_verified IN (0,1)),
  buyer_ack_verified INTEGER NOT NULL CHECK(buyer_ack_verified IN (0,1)),
  introduced_at TEXT, won_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_deals_status_idx ON dm_deals(status);

CREATE TABLE IF NOT EXISTS dm_invoices (
  id TEXT PRIMARY KEY, deal_id TEXT NOT NULL REFERENCES dm_deals(id),
  invoice_number TEXT NOT NULL UNIQUE, amount_zar INTEGER NOT NULL CHECK(amount_zar > 0),
  currency TEXT NOT NULL DEFAULT 'ZAR', due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ISSUED' CHECK(status IN ('ISSUED','PART_PAID','PAID','OVERDUE','VOID')),
  payment_url TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dm_payments (
  id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL REFERENCES dm_invoices(id),
  amount_zar INTEGER NOT NULL CHECK(amount_zar > 0),
  provider TEXT NOT NULL CHECK(provider IN ('IKHOKHA','BANK_TRANSFER')),
  provider_reference TEXT NOT NULL UNIQUE, received_at TEXT NOT NULL,
  verified_by TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('VERIFIED','REVERSED'))
);

CREATE TABLE IF NOT EXISTS dm_sources (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, feed_url TEXT NOT NULL,
  host TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  last_checked_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dm_discoveries (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES dm_sources(id),
  external_id TEXT NOT NULL, title TEXT NOT NULL, summary TEXT, source_url TEXT NOT NULL,
  discovered_at TEXT NOT NULL, review_status TEXT NOT NULL DEFAULT 'REVIEW'
    CHECK(review_status IN ('REVIEW','QUALIFIED','DISMISSED','CONVERTED')),
  UNIQUE(source_id,external_id)
);
CREATE INDEX IF NOT EXISTS dm_discoveries_review_idx ON dm_discoveries(review_status,discovered_at);

CREATE TABLE IF NOT EXISTS dm_audit_events (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, details_json TEXT NOT NULL CHECK(json_valid(details_json)),
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_audit_entity_idx ON dm_audit_events(entity_type,entity_id,occurred_at);
CREATE TRIGGER IF NOT EXISTS dm_audit_no_update BEFORE UPDATE ON dm_audit_events BEGIN
  SELECT RAISE(ABORT, 'DEALMAKER audit events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS dm_audit_no_delete BEFORE DELETE ON dm_audit_events BEGIN
  SELECT RAISE(ABORT, 'DEALMAKER audit events are append-only');
END;
