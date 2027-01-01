-- IZAKHONO Growth Engine durable PostgreSQL schema.
-- Apply only to the dedicated Growth Engine database/schema after backup.
-- This migration is additive and intentionally does not drop or rewrite existing data.

CREATE TABLE IF NOT EXISTS growth_payment_orders (
  id text PRIMARY KEY,
  entity_id text NOT NULL,
  property_slug text NOT NULL,
  offer text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  external_transaction_id text NOT NULL UNIQUE,
  paylink_id text NOT NULL UNIQUE,
  paylink_url text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','paid','failed','cancelled','refunded')),
  provider_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS growth_payment_orders_property_created
  ON growth_payment_orders (entity_id, property_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS growth_payment_orders_status_created
  ON growth_payment_orders (status, created_at);

CREATE TABLE IF NOT EXISTS growth_revenue_events (
  id text PRIMARY KEY,
  entity_id text NOT NULL,
  property_slug text NOT NULL,
  offer text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('sale','refund','adjustment')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  payment_reference text NOT NULL,
  verification_status text NOT NULL CHECK (verification_status IN ('pending','owner_confirmed','provider_confirmed','rejected')),
  provider text,
  provider_payment_id text,
  public_consent boolean NOT NULL DEFAULT false,
  public_message text NOT NULL DEFAULT '',
  recorded_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (entity_id, property_slug, event_type, payment_reference)
);

CREATE INDEX IF NOT EXISTS growth_revenue_events_property_recorded
  ON growth_revenue_events (entity_id, property_slug, recorded_at DESC);
CREATE INDEX IF NOT EXISTS growth_revenue_events_verification
  ON growth_revenue_events (verification_status, recorded_at DESC);

CREATE TABLE IF NOT EXISTS growth_leads (
  id text PRIMARY KEY,
  entity_id text NOT NULL,
  campaign_slug text NOT NULL,
  product_slug text NOT NULL,
  name text NOT NULL DEFAULT '',
  company text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  message text NOT NULL DEFAULT '',
  contact_consent boolean NOT NULL DEFAULT false,
  crm_status text NOT NULL DEFAULT 'queued'
    CHECK (crm_status IN ('queued','pushed','dead_letter')),
  crm_attempts integer NOT NULL DEFAULT 0 CHECK (crm_attempts >= 0),
  crm_next_retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS growth_leads_entity_created
  ON growth_leads (entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS growth_leads_crm_due
  ON growth_leads (crm_next_retry_at)
  WHERE crm_status = 'queued';

CREATE TABLE IF NOT EXISTS growth_audit_log (
  id bigserial PRIMARY KEY,
  entity_id text NOT NULL,
  actor_type text NOT NULL,
  actor_id text,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  request_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS growth_audit_log_entity_time
  ON growth_audit_log (entity_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS growth_audit_log_resource
  ON growth_audit_log (resource_type, resource_id, occurred_at DESC);

-- Application role should receive only the minimum required privileges.
-- Enable row-level security before any shared/multi-tenant database deployment.
-- Keep payment credentials in the private runtime secret store, never in these tables.
