BEGIN;
CREATE TABLE ride_quote_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES ride_tenants(id),
 passenger_account_id uuid NOT NULL,
 pickup_label text NOT NULL,
 pickup_lat numeric(9,6) NOT NULL CHECK(pickup_lat BETWEEN -90 AND 90),
 pickup_lng numeric(9,6) NOT NULL CHECK(pickup_lng BETWEEN -180 AND 180),
 dropoff_label text NOT NULL,
 dropoff_lat numeric(9,6) NOT NULL CHECK(dropoff_lat BETWEEN -90 AND 90),
 dropoff_lng numeric(9,6) NOT NULL CHECK(dropoff_lng BETWEEN -180 AND 180),
 amount_minor bigint NOT NULL CHECK(amount_minor>0),
 base_fare_minor bigint NOT NULL CHECK(base_fare_minor>0),
 booking_fee_minor bigint NOT NULL CHECK(booking_fee_minor>=0),
 pricing_version text NOT NULL,
 ride_type text NOT NULL CHECK(ride_type IN ('standard','comfort','xl')),
 seats_required smallint NOT NULL CHECK(seats_required BETWEEN 1 AND 20),
 distance_km numeric(10,3) NOT NULL CHECK(distance_km>0),
 duration_minutes numeric(10,2) NOT NULL CHECK(duration_minutes>0),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,passenger_account_id) REFERENCES ride_accounts(tenant_id,id),
 UNIQUE(tenant_id,id)
);
CREATE INDEX ride_quote_tokens_expiry_idx ON ride_quote_tokens(tenant_id,passenger_account_id,expires_at) WHERE consumed_at IS NULL;
ALTER TABLE ride_quote_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE ride_quote_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY ride_quote_tokens_tenant_policy ON ride_quote_tokens
 FOR ALL
 USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
INSERT INTO ride_schema_migrations(version) VALUES ('0007_server_bound_quote_tokens') ON CONFLICT(version) DO NOTHING;
GRANT SELECT,INSERT,UPDATE ON ride_quote_tokens TO iza_ride_app;
COMMIT;
