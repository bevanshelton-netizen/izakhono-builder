-- ALLSPORT TOURS PostgreSQL foundation
-- Apply through IZAKHONO DATA migration runner only after target database is confirmed.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE supplier_status AS ENUM ('PROSPECT','CONTACTED','RESPONDED','DOCUMENTS_REQUESTED','UNDER_REVIEW','VERIFIED','APPROVED','ACTIVE','PERFORMANCE_MONITORING','SUSPENDED','REJECTED');
CREATE TYPE package_status AS ENUM ('DRAFT','SUPPLIER_QUOTING','VISA_FEASIBILITY','INTEREST_ONLY','READY_FOR_APPROVAL','BOOKABLE','CLOSED');
CREATE TYPE booking_status AS ENUM ('ENQUIRY','QUOTED','AWAITING_CUSTOMER','AWAITING_FUNDS','SUPPLIER_CONFIRMATION','CONFIRMED','TRAVEL_READY','COMPLETED','CANCELLED','REFUND_PENDING','REFUNDED');
CREATE TYPE travel_tier AS ENUM ('DISCOVERY','COMFORT','PREMIUM','LUXURY','BESPOKE');

CREATE TABLE tenants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 legal_name text NOT NULL,
 trading_name text NOT NULL,
 registration_number text,
 country_code char(2) NOT NULL DEFAULT 'ZA',
 currency char(3) NOT NULL DEFAULT 'ZAR',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 email text NOT NULL,
 display_name text NOT NULL,
 role text NOT NULL CHECK(role IN ('OWNER','ADMIN','OPERATIONS','SALES','FINANCE','SUPPLIER_MANAGER','SUPPORT','READ_ONLY')),
 auth_subject text UNIQUE,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,email)
);
CREATE TABLE suppliers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 legal_name text NOT NULL,
 trading_name text,
 category text NOT NULL,
 country_code char(2),
 website text,
 contact_name text,
 contact_email text,
 contact_phone text,
 status supplier_status NOT NULL DEFAULT 'PROSPECT',
 verification_notes text,
 approved_by uuid REFERENCES app_users(id),
 approved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE supplier_evidence (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
 evidence_type text NOT NULL,
 storage_key text NOT NULL,
 issuer text,
 issued_at date,
 expires_at date,
 verified_by uuid REFERENCES app_users(id),
 verified_at timestamptz,
 checksum_sha256 char(64),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE supplier_terms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 supplier_id uuid NOT NULL REFERENCES suppliers(id),
 product_scope text NOT NULL,
 commission_percent numeric(7,4),
 net_rate_allowed boolean NOT NULL DEFAULT false,
 resale_rights text NOT NULL DEFAULT 'UNCONFIRMED',
 territory text,
 minimum_volume integer,
 deposit_required boolean NOT NULL DEFAULT false,
 payment_terms text,
 cancellation_terms text,
 contract_evidence_id uuid REFERENCES supplier_evidence(id),
 valid_from date,
 valid_to date,
 approved boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 name text NOT NULL,
 sport text NOT NULL,
 organiser text,
 venue text,
 city text,
 country_code char(2),
 starts_at timestamptz,
 ends_at timestamptz,
 official_url text,
 ticket_authority_status text NOT NULL DEFAULT 'UNCONFIRMED',
 source_checked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE packages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 event_id uuid REFERENCES events(id),
 name text NOT NULL,
 tier travel_tier NOT NULL,
 destination_city text,
 destination_country char(2),
 duration_days integer CHECK(duration_days > 0),
 status package_status NOT NULL DEFAULT 'DRAFT',
 public_summary text,
 bookable_at timestamptz,
 approved_by uuid REFERENCES app_users(id),
 approved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((status <> 'BOOKABLE') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND bookable_at IS NOT NULL))
);
CREATE TABLE package_components (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 package_id uuid NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
 supplier_id uuid REFERENCES suppliers(id),
 component_type text NOT NULL,
 description text NOT NULL,
 quantity numeric(12,3) NOT NULL DEFAULT 1,
 currency char(3) NOT NULL,
 unit_cost_minor bigint NOT NULL CHECK(unit_cost_minor >= 0),
 supplier_reference text,
 rights_verified boolean NOT NULL DEFAULT false,
 inventory_confirmed boolean NOT NULL DEFAULT false,
 due_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE package_quotes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 package_id uuid NOT NULL REFERENCES packages(id),
 currency char(3) NOT NULL,
 fx_rate numeric(18,8) NOT NULL DEFAULT 1,
 supplier_cost_minor bigint NOT NULL CHECK(supplier_cost_minor >= 0),
 taxes_fees_minor bigint NOT NULL DEFAULT 0 CHECK(taxes_fees_minor >= 0),
 payment_cost_minor bigint NOT NULL DEFAULT 0 CHECK(payment_cost_minor >= 0),
 risk_reserve_minor bigint NOT NULL DEFAULT 0 CHECK(risk_reserve_minor >= 0),
 sell_price_minor bigint NOT NULL CHECK(sell_price_minor >= 0),
 gross_margin_percent numeric(7,4) NOT NULL,
 contribution_minor bigint NOT NULL,
 approved_by uuid REFERENCES app_users(id),
 approved_at timestamptz,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 full_name text NOT NULL,
 email text NOT NULL,
 phone text,
 country_code char(2),
 preferred_currency char(3),
 marketing_consent_at timestamptz,
 privacy_notice_version text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,email)
);
CREATE TABLE travel_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 name text NOT NULL,
 organiser_customer_id uuid REFERENCES customers(id),
 target_size integer CHECK(target_size > 0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE bookings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 package_id uuid NOT NULL REFERENCES packages(id),
 customer_id uuid NOT NULL REFERENCES customers(id),
 group_id uuid REFERENCES travel_groups(id),
 status booking_status NOT NULL DEFAULT 'ENQUIRY',
 party_size integer NOT NULL DEFAULT 1 CHECK(party_size > 0),
 currency char(3) NOT NULL,
 total_minor bigint NOT NULL CHECK(total_minor >= 0),
 deposit_due_minor bigint NOT NULL DEFAULT 0,
 supplier_due_at timestamptz,
 confirmed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE group_contributions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
 contributor_name text NOT NULL,
 contributor_email text,
 amount_due_minor bigint NOT NULL CHECK(amount_due_minor >= 0),
 due_at timestamptz,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PARTIAL','PAID','OVERDUE','REFUNDED')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE payment_ledger (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL REFERENCES bookings(id),
 contribution_id uuid REFERENCES group_contributions(id),
 provider text NOT NULL,
 provider_reference text,
 currency char(3) NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor > 0),
 status text NOT NULL CHECK(status IN ('INITIATED','PENDING','SETTLED','FAILED','REFUND_PENDING','REFUNDED','DISPUTED')),
 received_at timestamptz,
 reconciled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider,provider_reference)
);
CREATE TABLE visa_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL REFERENCES bookings(id),
 traveller_customer_id uuid NOT NULL REFERENCES customers(id),
 destination_country char(2) NOT NULL,
 passport_country char(2),
 travel_date date,
 status text NOT NULL DEFAULT 'NOT_STARTED' CHECK(status IN ('NOT_STARTED','CHECKLIST_SENT','DOCUMENTS_PENDING','READY_FOR_REVIEW','REFERRED_TO_AUTHORITY','COMPLETED','WITHDRAWN')),
 disclaimer_acknowledged_at timestamptz,
 assigned_to uuid REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE traveller_incidents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL REFERENCES bookings(id),
 severity text NOT NULL CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
 incident_type text NOT NULL,
 description text NOT NULL,
 occurred_at timestamptz NOT NULL,
 response_owner uuid REFERENCES app_users(id),
 resolution text,
 closed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL REFERENCES customers(id),
 purpose text NOT NULL,
 notice_version text NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT now(),
 withdrawn_at timestamptz,
 source text NOT NULL
);
CREATE TABLE audit_log (
 id bigserial PRIMARY KEY,
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 actor_user_id uuid REFERENCES app_users(id),
 action text NOT NULL,
 entity_type text NOT NULL,
 entity_id uuid,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX suppliers_tenant_status_idx ON suppliers(tenant_id,status);
CREATE INDEX events_sport_date_idx ON events(sport,starts_at);
CREATE INDEX packages_tenant_status_idx ON packages(tenant_id,status);
CREATE INDEX bookings_tenant_status_idx ON bookings(tenant_id,status);
CREATE INDEX bookings_customer_idx ON bookings(customer_id,created_at DESC);
CREATE INDEX payments_booking_status_idx ON payment_ledger(booking_id,status);
CREATE INDEX audit_tenant_created_idx ON audit_log(tenant_id,created_at DESC);

-- Security note: enable PostgreSQL RLS for tenant_id tables in deployment migration.
-- Never grant public/anonymous access to customer, payment, passport or incident records.
