-- Prevent cross-tenant NAV-provider references from fleets and driver profiles.
BEGIN;
ALTER TABLE ride_nav_providers ADD CONSTRAINT ride_nav_providers_tenant_id_id_key UNIQUE (tenant_id,id);
ALTER TABLE ride_fleets DROP CONSTRAINT IF EXISTS ride_fleets_nav_provider_id_fkey;
ALTER TABLE ride_fleets ADD CONSTRAINT ride_fleets_tenant_nav_provider_fk
  FOREIGN KEY (tenant_id,nav_provider_id) REFERENCES ride_nav_providers(tenant_id,id);
ALTER TABLE ride_driver_profiles DROP CONSTRAINT IF EXISTS ride_driver_profiles_nav_provider_id_fkey;
ALTER TABLE ride_driver_profiles ADD CONSTRAINT ride_driver_profiles_tenant_nav_provider_fk
  FOREIGN KEY (tenant_id,nav_provider_id) REFERENCES ride_nav_providers(tenant_id,id);
COMMIT;
