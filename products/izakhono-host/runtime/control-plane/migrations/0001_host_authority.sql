-- IZAKHONO HOST native PostgreSQL authority schema.
-- Additive migration draft. NOT executed by CI or against any live database.
-- TEXT identifiers preserve existing D1 IDs for a future reconciled import.
BEGIN;
CREATE TABLE IF NOT EXISTS host_customers (
 id TEXT PRIMARY KEY, legal_name TEXT NOT NULL, trading_name TEXT NOT NULL DEFAULT '',
 registration_number TEXT NOT NULL DEFAULT '', primary_contact TEXT NOT NULL DEFAULT '',
 email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active',
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_domains (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES host_customers(id), domain TEXT NOT NULL UNIQUE,
 registrar TEXT NOT NULL DEFAULT '', registrar_status TEXT NOT NULL DEFAULT 'unknown', expires_at TIMESTAMPTZ,
 auto_renew BOOLEAN NOT NULL DEFAULT FALSE, dns_provider TEXT NOT NULL DEFAULT 'pending-owned-dns',
 dns_status TEXT NOT NULL DEFAULT 'unknown', verification_status TEXT NOT NULL DEFAULT 'pending',
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_sites (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES host_customers(id), domain_id TEXT REFERENCES host_domains(id),
 name TEXT NOT NULL, deployment_provider TEXT NOT NULL DEFAULT 'izakhono-native', provider_project_id TEXT NOT NULL DEFAULT '',
 deployment_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'planned', ssl_status TEXT NOT NULL DEFAULT 'pending',
 canonical_host TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_dns_records (
 id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES host_domains(id) ON DELETE CASCADE,
 record_type TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL,
 ttl INTEGER NOT NULL DEFAULT 300 CHECK (ttl BETWEEN 30 AND 86400), proxied BOOLEAN NOT NULL DEFAULT FALSE,
 status TEXT NOT NULL DEFAULT 'planned', provider_record_id TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_mailboxes (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES host_customers(id), domain_id TEXT NOT NULL REFERENCES host_domains(id),
 address TEXT NOT NULL UNIQUE, provider TEXT NOT NULL DEFAULT 'izakhono-mail', status TEXT NOT NULL DEFAULT 'planned',
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_plans (
 id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 monthly_price_cents BIGINT NOT NULL CHECK (monthly_price_cents >= 0),
 included_mailboxes INTEGER NOT NULL DEFAULT 0 CHECK (included_mailboxes >= 0), active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS host_subscriptions (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES host_customers(id), plan_id TEXT NOT NULL REFERENCES host_plans(id),
 status TEXT NOT NULL DEFAULT 'pending', started_at TIMESTAMPTZ, renews_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_invoices (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES host_customers(id), invoice_number TEXT NOT NULL UNIQUE,
 amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0), currency CHAR(3) NOT NULL DEFAULT 'ZAR',
 status TEXT NOT NULL DEFAULT 'unpaid', issued_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, paid_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS host_jobs (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES host_customers(id), job_type TEXT NOT NULL,
 target_id TEXT NOT NULL DEFAULT '', provider TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'queued',
 attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0), input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
 result_json JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_audit_events (
 id TEXT PRIMARY KEY, customer_id TEXT REFERENCES host_customers(id), event_type TEXT NOT NULL,
 actor TEXT NOT NULL DEFAULT 'system', detail_json JSONB NOT NULL DEFAULT '{}'::jsonb,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_idempotency_keys (
 key TEXT PRIMARY KEY, operation TEXT NOT NULL, request_hash TEXT NOT NULL,
 response_status INTEGER, response_json JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS host_domains_customer_created_idx ON host_domains(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS host_sites_customer_created_idx ON host_sites(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS host_mailboxes_customer_idx ON host_mailboxes(customer_id);
CREATE INDEX IF NOT EXISTS host_subscriptions_customer_status_idx ON host_subscriptions(customer_id, status);
CREATE INDEX IF NOT EXISTS host_invoices_customer_status_idx ON host_invoices(customer_id, status);
CREATE INDEX IF NOT EXISTS host_jobs_status_created_idx ON host_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS host_jobs_customer_created_idx ON host_jobs(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS host_audit_customer_created_idx ON host_audit_events(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS host_audit_event_created_idx ON host_audit_events(event_type, created_at DESC);
INSERT INTO host_plans(id, code, name, monthly_price_cents, included_mailboxes)
VALUES ('plan_business','business','IZAKHONO HOST Business',24900,5)
ON CONFLICT (id) DO NOTHING;
COMMIT;
