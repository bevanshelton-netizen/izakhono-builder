-- IZA RIDE PostgreSQL foundation. Apply only after reviewing against the IZAKHONO DB migration policy.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS ride_tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ride_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  fortress_subject_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('passenger','driver','fleet_admin','dispatcher','support','finance','owner')),
  display_name text NOT NULL,
  phone_e164 text,
  email text,
  identity_status text NOT NULL DEFAULT 'pending' CHECK (identity_status IN ('pending','verified','rejected','expired','suspended')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, fortress_subject_id),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS ride_nav_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  account_id uuid NOT NULL,
  nav_provider_id text NOT NULL,
  provider_type text NOT NULL CHECK (provider_type IN ('individual_driver','fleet_operator','transport_company')),
  verification_status text NOT NULL CHECK (verification_status IN ('pending','verified','rejected','expired','suspended')),
  agreement_status text NOT NULL CHECK (agreement_status IN ('pending','signed','revoked','expired')),
  service_permissions text[] NOT NULL DEFAULT '{}',
  verified_at timestamptz,
  valid_until timestamptz,
  last_checked_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, account_id) REFERENCES ride_accounts(tenant_id,id),
  UNIQUE (tenant_id, nav_provider_id)
);

CREATE TABLE IF NOT EXISTS ride_fleets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  nav_provider_id uuid NOT NULL REFERENCES ride_nav_providers(id),
  legal_name text NOT NULL,
  registration_number text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ride_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  fleet_id uuid REFERENCES ride_fleets(id),
  registration_number text NOT NULL,
  make text NOT NULL,
  model text NOT NULL,
  year integer CHECK (year BETWEEN 1980 AND 2100),
  seats smallint NOT NULL CHECK (seats BETWEEN 1 AND 20),
  roadworthy_until date,
  operating_permit_until date,
  insurance_until date,
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','rejected','expired','suspended')),
  status text NOT NULL DEFAULT 'inactive' CHECK (status IN ('active','inactive','maintenance','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, registration_number),
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,fleet_id) REFERENCES ride_fleets(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ride_driver_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  account_id uuid NOT NULL,
  nav_provider_id uuid NOT NULL REFERENCES ride_nav_providers(id),
  vehicle_id uuid,
  licence_number_hash text NOT NULL,
  licence_valid_until date NOT NULL,
  professional_permit_until date,
  availability text NOT NULL DEFAULT 'offline' CHECK (availability IN ('offline','available','offered','on_trip','suspended')),
  rating numeric(3,2) CHECK (rating BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,account_id),
  FOREIGN KEY (tenant_id,account_id) REFERENCES ride_accounts(tenant_id,id),
  FOREIGN KEY (tenant_id,vehicle_id) REFERENCES ride_vehicles(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ride_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  passenger_account_id uuid NOT NULL,
  driver_profile_id uuid,
  vehicle_id uuid,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','dispatching','accepted','driver_arriving','in_progress','completed','cancelled','expired','disputed')),
  pickup_label text NOT NULL,
  pickup_lat numeric(9,6) NOT NULL CHECK (pickup_lat BETWEEN -90 AND 90),
  pickup_lng numeric(9,6) NOT NULL CHECK (pickup_lng BETWEEN -180 AND 180),
  dropoff_label text NOT NULL,
  dropoff_lat numeric(9,6) NOT NULL CHECK (dropoff_lat BETWEEN -90 AND 90),
  dropoff_lng numeric(9,6) NOT NULL CHECK (dropoff_lng BETWEEN -180 AND 180),
  currency char(3) NOT NULL DEFAULT 'ZAR' CHECK (currency = 'ZAR'),
  quoted_fare_minor bigint NOT NULL CHECK (quoted_fare_minor > 0),
  final_fare_minor bigint CHECK (final_fare_minor >= 0),
  requested_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  FOREIGN KEY (tenant_id,passenger_account_id) REFERENCES ride_accounts(tenant_id,id),
  FOREIGN KEY (tenant_id,driver_profile_id) REFERENCES ride_driver_profiles(tenant_id,id),
  FOREIGN KEY (tenant_id,vehicle_id) REFERENCES ride_vehicles(tenant_id,id),
  UNIQUE (tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ride_trip_events (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  trip_id uuid NOT NULL,
  actor_account_id uuid,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,trip_id) REFERENCES ride_trips(tenant_id,id),
  FOREIGN KEY (tenant_id,actor_account_id) REFERENCES ride_accounts(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ride_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  trip_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider = 'ikhokha'),
  provider_payment_id text,
  external_transaction_id text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL DEFAULT 'ZAR' CHECK (currency = 'ZAR'),
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','pending','paid','failed','cancelled','refunded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,trip_id) REFERENCES ride_trips(tenant_id,id),
  UNIQUE (tenant_id,external_transaction_id),
  UNIQUE (provider,provider_payment_id)
);

CREATE TABLE IF NOT EXISTS ride_ledger_entries (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  trip_id uuid NOT NULL,
  payment_id uuid REFERENCES ride_payments(id),
  account_id uuid,
  entry_type text NOT NULL CHECK (entry_type IN ('fare_gross','platform_commission','driver_earning','driver_tip','refund','adjustment')),
  amount_minor bigint NOT NULL CHECK (amount_minor <> 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,trip_id) REFERENCES ride_trips(tenant_id,id),
  FOREIGN KEY (tenant_id,account_id) REFERENCES ride_accounts(tenant_id,id),
  UNIQUE (tenant_id,idempotency_key)
);

CREATE TABLE IF NOT EXISTS ride_safety_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  trip_id uuid,
  reporter_account_id uuid,
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  category text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','referred')),
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  FOREIGN KEY (tenant_id,trip_id) REFERENCES ride_trips(tenant_id,id),
  FOREIGN KEY (tenant_id,reporter_account_id) REFERENCES ride_accounts(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ride_audit_events (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  actor_subject text NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text NOT NULL,
  request_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ride_idempotency (
  tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,idempotency_key)
);

CREATE INDEX IF NOT EXISTS ride_trips_dispatch_idx ON ride_trips(tenant_id,status,requested_at);
CREATE INDEX IF NOT EXISTS ride_driver_availability_idx ON ride_driver_profiles(tenant_id,availability);
CREATE INDEX IF NOT EXISTS ride_events_trip_idx ON ride_trip_events(tenant_id,trip_id,created_at);
CREATE INDEX IF NOT EXISTS ride_audit_resource_idx ON ride_audit_events(tenant_id,resource_type,resource_id,created_at);

COMMIT;
