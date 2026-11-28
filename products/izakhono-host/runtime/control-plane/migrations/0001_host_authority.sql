-- IZAKHONO HOST native PostgreSQL authority schema.
-- Additive migration draft. NOT executed by CI or against any live database.
-- TEXT identifiers preserve existing D1 IDs for a future reconciled import.
-- SQLite legacy booleans/JSON/timestamps require explicit conversion during import.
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
 id TEXT PRIMARY KEY, customer_id TEXT REFERENCES host_customers(id), domain_id TEXT REFERENCES host_domains(id),
 domain TEXT NOT NULL UNIQUE, name TEXT NOT NULL, source_ref TEXT NOT NULL DEFAULT 'internal',
 runtime TEXT NOT NULL DEFAULT 'izakhono-native', deployment_provider TEXT NOT NULL DEFAULT 'izakhono-native',
 provider_project_id TEXT NOT NULL DEFAULT '', deployment_url TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'planned', ssl_status TEXT NOT NULL DEFAULT 'pending',
 canonical_host TEXT NOT NULL DEFAULT '', public_live BOOLEAN NOT NULL DEFAULT FALSE,
 acceptance_json JSONB NOT NULL DEFAULT '{"https":false,"content":true,"dns":false}'::jsonb,
 accepted_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS host_deployments (
 id TEXT PRIMARY KEY, site_id TEXT NOT NULL REFERENCES host_sites(id) ON DELETE CASCADE,
 deployment_json JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Legacy host_dns_records used TTL=1 as a provider-default sentinel; preserve it during reconciliation.
CREATE TABLE IF NOT EXISTS host_dns_records (
 id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES host_domains(id) ON DELETE CASCADE,
 record_type TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL,
 ttl INTEGER NOT NULL DEFAULT 300 CHECK (ttl BETWEEN 1 AND 86400), proxied BOOLEAN NOT NULL DEFAULT FALSE,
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

-- Preserve the separate owned DNS Authority v1 model as well as legacy customer DNS records.
CREATE TABLE IF NOT EXISTS dns_zones (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES host_customers(id), zone_name TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','paused','failed')),
 serial INTEGER NOT NULL DEFAULT 1, primary_nameserver TEXT NOT NULL, secondary_nameserver TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS dns_records (
 id TEXT PRIMARY KEY, zone_id TEXT NOT NULL REFERENCES dns_zones(id) ON DELETE CASCADE,
 name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('A','AAAA','CNAME','MX','TXT','NS','SRV','CAA','SOA')),
 ttl INTEGER NOT NULL DEFAULT 300 CHECK (ttl BETWEEN 1 AND 86400), priority INTEGER, value TEXT NOT NULL,
 proxied BOOLEAN NOT NULL DEFAULT FALSE, enabled BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(zone_id,name,type,priority,value)
);
CREATE TABLE IF NOT EXISTS dns_audit_events (
 id TEXT PRIMARY KEY, zone_id TEXT REFERENCES dns_zones(id), action TEXT NOT NULL, actor TEXT NOT NULL,
 details_json JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS dns_delegations (
 id TEXT PRIMARY KEY, zone_id TEXT NOT NULL REFERENCES dns_zones(id) ON DELETE CASCADE,
 nameserver TEXT NOT NULL, address TEXT,
 role TEXT NOT NULL CHECK (role IN ('primary','secondary','tertiary')),
 verified BOOLEAN NOT NULL DEFAULT FALSE, last_checked_at TIMESTAMPTZ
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
CREATE INDEX IF NOT EXISTS idx_dns_records_zone_name ON dns_records(zone_id,name);
CREATE INDEX IF NOT EXISTS idx_dns_zones_customer ON dns_zones(customer_id);
INSERT INTO host_plans(id, code, name, monthly_price_cents, included_mailboxes)
VALUES ('plan_business','business','IZAKHONO HOST Business',24900,5)
ON CONFLICT (id) DO NOTHING;
COMMIT;
