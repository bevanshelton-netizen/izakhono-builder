-- ALLSPORT TOURS operational hardening migration 0002
-- Run with the IZAKHONO DATA migration identity, then bind runtime roles with least privilege.
CREATE TABLE IF NOT EXISTS public_enquiries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL,
 email text NOT NULL,
 sport text NOT NULL,
 destination text,
 tier text,
 party_size integer NOT NULL DEFAULT 1 CHECK(party_size BETWEEN 1 AND 1000),
 message text,
 status text NOT NULL DEFAULT 'NEW' CHECK(status IN ('NEW','CONTACTED','QUALIFIED','CLOSED','SPAM')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS public_enquiries_created_idx ON public_enquiries(created_at DESC);
ALTER TABLE packages ADD COLUMN IF NOT EXISTS visa_feasibility_checked boolean NOT NULL DEFAULT false;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS customer_terms_ready boolean NOT NULL DEFAULT false;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS ticket_authority_verified boolean NOT NULL DEFAULT false;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS readiness_checked_at timestamptz;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS readiness_evidence jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Tenant isolation for all tenant-owned parent records.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['app_users','suppliers','events','packages','customers','travel_groups','bookings','audit_log'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I',t);
  EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'',true)::uuid) WITH CHECK (tenant_id = current_setting(''app.tenant_id'',true)::uuid)',t);
 END LOOP;
END $$;

-- Child records inherit tenant access only through their owning parent.
ALTER TABLE supplier_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_evidence FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON supplier_evidence;
CREATE POLICY tenant_isolation ON supplier_evidence USING (EXISTS(SELECT 1 FROM suppliers s WHERE s.id=supplier_id AND s.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM suppliers s WHERE s.id=supplier_id AND s.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE supplier_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_terms FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON supplier_terms;
CREATE POLICY tenant_isolation ON supplier_terms USING (EXISTS(SELECT 1 FROM suppliers s WHERE s.id=supplier_id AND s.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM suppliers s WHERE s.id=supplier_id AND s.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE package_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE package_components FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON package_components;
CREATE POLICY tenant_isolation ON package_components USING (EXISTS(SELECT 1 FROM packages p WHERE p.id=package_id AND p.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM packages p WHERE p.id=package_id AND p.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE package_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE package_quotes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON package_quotes;
CREATE POLICY tenant_isolation ON package_quotes USING (EXISTS(SELECT 1 FROM packages p WHERE p.id=package_id AND p.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM packages p WHERE p.id=package_id AND p.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE group_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_contributions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON group_contributions;
CREATE POLICY tenant_isolation ON group_contributions USING (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE payment_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_ledger FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON payment_ledger;
CREATE POLICY tenant_isolation ON payment_ledger USING (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE visa_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE visa_cases FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON visa_cases;
CREATE POLICY tenant_isolation ON visa_cases USING (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE traveller_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE traveller_incidents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON traveller_incidents;
CREATE POLICY tenant_isolation ON traveller_incidents USING (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM bookings b WHERE b.id=booking_id AND b.tenant_id=current_setting('app.tenant_id',true)::uuid));

ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE consents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON consents;
CREATE POLICY tenant_isolation ON consents USING (EXISTS(SELECT 1 FROM customers c WHERE c.id=customer_id AND c.tenant_id=current_setting('app.tenant_id',true)::uuid)) WITH CHECK (EXISTS(SELECT 1 FROM customers c WHERE c.id=customer_id AND c.tenant_id=current_setting('app.tenant_id',true)::uuid));

-- Public enquiries contain contact details and are not exposed by anonymous SELECT.
ALTER TABLE public_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_enquiries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_enquiry_insert ON public_enquiries;
CREATE POLICY public_enquiry_insert ON public_enquiries FOR INSERT WITH CHECK (true);
-- No anonymous or tenant-wide SELECT policy is created for public enquiries.
-- A future staff inbox must add tenant ownership and explicit role checks.

-- Restrict public insert to the runtime role and deny anonymous read/update/delete at grants level.
