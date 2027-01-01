-- ALLSPORT TOURS migration 0003: public catalogue and tenant-owned enquiries
ALTER TABLE public_enquiries ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES tenants(id);
CREATE INDEX IF NOT EXISTS public_enquiries_tenant_created_idx ON public_enquiries(tenant_id,created_at DESC);

DROP POLICY IF EXISTS public_event_catalogue ON events;
CREATE POLICY public_event_catalogue ON events FOR SELECT USING (true);

DROP POLICY IF EXISTS public_package_catalogue ON packages;
CREATE POLICY public_package_catalogue ON packages FOR SELECT USING (status='BOOKABLE' AND bookable_at IS NOT NULL AND bookable_at<=now());

DROP POLICY IF EXISTS public_enquiry_insert ON public_enquiries;
CREATE POLICY public_enquiry_insert ON public_enquiries FOR INSERT WITH CHECK (tenant_id = current_setting('app.tenant_id',true)::uuid);
DROP POLICY IF EXISTS tenant_enquiry_read ON public_enquiries;
CREATE POLICY tenant_enquiry_read ON public_enquiries FOR SELECT USING (tenant_id=current_setting('app.tenant_id',true)::uuid);

-- The application database role must be granted only the minimum SELECT/INSERT/UPDATE
-- privileges needed by the API. Public routes must never be given broad enquiry reads.
