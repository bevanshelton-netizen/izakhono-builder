-- ALLSPORT TOURS supplier portal access and contact identity binding.
-- PostgreSQL 15+; apply only through the IZAKHONO migration runner.
-- Access grants are created only by an ALLSPORT OWNER after the supplier is ACTIVE.
BEGIN;

ALTER TABLE supplier_contacts
  ADD COLUMN principal_id uuid REFERENCES app_principals(id);

CREATE UNIQUE INDEX idx_supplier_contacts_principal
  ON supplier_contacts(principal_id) WHERE principal_id IS NOT NULL;

CREATE TABLE supplier_principal_access (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  principal_id uuid NOT NULL UNIQUE REFERENCES app_principals(id) ON DELETE CASCADE,
  access_role text NOT NULL CHECK (access_role IN (
    'SUPPLIER_ADMIN','SALES','GROUPS','TICKETING','FINANCE','OPERATIONS','LEGAL','SAFETY','VIEW_ONLY'
  )),
  access_state text NOT NULL DEFAULT 'ACTIVE'
    CHECK (access_state IN ('ACTIVE','SUSPENDED','REVOKED')),
  granted_by uuid NOT NULL REFERENCES app_principals(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  valid_until date,
  revoked_by uuid REFERENCES app_principals(id),
  revoked_at timestamptz,
  UNIQUE (supplier_id,principal_id),
  CHECK (
    (access_state='REVOKED' AND revoked_by IS NOT NULL AND revoked_at IS NOT NULL)
    OR (access_state<>'REVOKED' AND revoked_by IS NULL AND revoked_at IS NULL)
  )
);

CREATE FUNCTION allsport_validate_supplier_portal_grant() RETURNS trigger
LANGUAGE plpgsql AS $supplier_portal_guard$
BEGIN
  IF TG_OP='INSERT' OR NEW.access_state='ACTIVE' THEN
    IF NOT EXISTS (
      SELECT 1 FROM principal_roles pr
      JOIN app_roles r ON r.id=pr.role_id AND r.role_key='OWNER'
      WHERE pr.principal_id=NEW.granted_by
    ) THEN
      RAISE EXCEPTION 'Supplier portal access must be granted by an ALLSPORT OWNER'
        USING ERRCODE='check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM principal_roles pr
      JOIN app_roles r ON r.id=pr.role_id AND r.role_key='SUPPLIER_USER'
      WHERE pr.principal_id=NEW.principal_id
    ) THEN
      RAISE EXCEPTION 'Supplier portal principal must have SUPPLIER_USER application role'
        USING ERRCODE='check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM suppliers s
      WHERE s.id=NEW.supplier_id AND s.lifecycle_state='ACTIVE'
    ) THEN
      RAISE EXCEPTION 'Active supplier portal access requires an ACTIVE supplier'
        USING ERRCODE='check_violation';
    END IF;
    IF NEW.valid_until IS NOT NULL AND NEW.valid_until<CURRENT_DATE THEN
      RAISE EXCEPTION 'Supplier portal access cannot be activated after expiry'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$supplier_portal_guard$;

CREATE TRIGGER supplier_portal_grant_guard
BEFORE INSERT OR UPDATE ON supplier_principal_access
FOR EACH ROW EXECUTE FUNCTION allsport_validate_supplier_portal_grant();

CREATE FUNCTION allsport_validate_supplier_contact_principal() RETURNS trigger
LANGUAGE plpgsql AS $supplier_portal_guard$
BEGIN
  IF NEW.principal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM supplier_principal_access spa
    JOIN app_principals p ON p.id=spa.principal_id
    WHERE spa.supplier_id=NEW.supplier_id
      AND spa.principal_id=NEW.principal_id
      AND spa.access_state='ACTIVE'
      AND (spa.valid_until IS NULL OR spa.valid_until>=CURRENT_DATE)
      AND p.status='active'
      AND lower(p.email_normalized)=lower(NEW.email_normalized)
  ) THEN
    RAISE EXCEPTION 'Supplier contact must match an active supplier portal principal and verified email'
      USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END;
$supplier_portal_guard$;

CREATE TRIGGER supplier_contact_principal_guard
BEFORE INSERT OR UPDATE OF supplier_id,principal_id,email_normalized ON supplier_contacts
FOR EACH ROW EXECUTE FUNCTION allsport_validate_supplier_contact_principal();

CREATE FUNCTION allsport_suspend_supplier_portal_access() RETURNS trigger
LANGUAGE plpgsql AS $supplier_portal_guard$
BEGIN
  IF NEW.lifecycle_state<>'ACTIVE' AND OLD.lifecycle_state='ACTIVE' THEN
    UPDATE supplier_principal_access
       SET access_state='SUSPENDED'
     WHERE supplier_id=NEW.id AND access_state='ACTIVE';
  END IF;
  RETURN NEW;
END;
$supplier_portal_guard$;

CREATE TRIGGER supplier_lifecycle_suspends_portal_access
AFTER UPDATE OF lifecycle_state ON suppliers
FOR EACH ROW EXECUTE FUNCTION allsport_suspend_supplier_portal_access();

CREATE FUNCTION allsport_unbind_supplier_contact_on_access_suspension() RETURNS trigger
LANGUAGE plpgsql AS $supplier_portal_guard$
BEGIN
  UPDATE supplier_contacts
     SET principal_id=NULL,updated_at=now()
   WHERE supplier_id=NEW.supplier_id AND principal_id=NEW.principal_id;
  RETURN NEW;
END;
$supplier_portal_guard$;

CREATE TRIGGER supplier_portal_access_unbind_contact
AFTER UPDATE OF access_state ON supplier_principal_access
FOR EACH ROW
WHEN (OLD.access_state='ACTIVE' AND NEW.access_state IN ('SUSPENDED','REVOKED'))
EXECUTE FUNCTION allsport_unbind_supplier_contact_on_access_suspension();

CREATE INDEX idx_supplier_portal_access_supplier
  ON supplier_principal_access(supplier_id,access_state,valid_until);

COMMIT;
