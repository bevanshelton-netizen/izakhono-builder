-- ALLSPORT TOURS migration 0004: auditable package-component verification
ALTER TABLE package_components ADD COLUMN IF NOT EXISTS rights_evidence_ref text;
ALTER TABLE package_components ADD COLUMN IF NOT EXISTS inventory_evidence_ref text;
ALTER TABLE package_components ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES app_users(id);
ALTER TABLE package_components ADD COLUMN IF NOT EXISTS verified_at timestamptz;
