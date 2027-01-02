-- Acceptance tests for migration 004; run after migrations/tests 001–003.
INSERT INTO app_principals (id,fortress_subject_id,display_name,email_normalized)
VALUES
 ('21000000-0000-4000-8000-000000000003','ci:supplier-user','Supplier Portal User','supplier-ci@example.invalid'),
 ('21000000-0000-4000-8000-000000000004','ci:supplier-user-two','Supplier Portal User Two','supplier-two@example.invalid');

INSERT INTO principal_roles (principal_id,role_id)
SELECT '21000000-0000-4000-8000-000000000003',id FROM app_roles WHERE role_key='SUPPLIER_USER';
INSERT INTO principal_roles (principal_id,role_id)
SELECT '21000000-0000-4000-8000-000000000004',id FROM app_roles WHERE role_key='SUPPLIER_USER';

INSERT INTO supplier_principal_access (
 id,supplier_id,principal_id,access_role,access_state,granted_by
) VALUES (
 '26000000-0000-4000-8000-000000000001',
 '22000000-0000-4000-8000-000000000001',
 '21000000-0000-4000-8000-000000000003',
 'SUPPLIER_ADMIN','ACTIVE','21000000-0000-4000-8000-000000000001'
);

UPDATE supplier_contacts
SET principal_id='21000000-0000-4000-8000-000000000003'
WHERE id='25000000-0000-4000-8000-000000000001';

DO $supplier_access$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM supplier_principal_access
    WHERE supplier_id='22000000-0000-4000-8000-000000000001'
      AND principal_id='21000000-0000-4000-8000-000000000003'
      AND access_state='ACTIVE'
  ) THEN RAISE EXCEPTION 'Supplier portal access grant missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM supplier_contacts
    WHERE id='25000000-0000-4000-8000-000000000001'
      AND principal_id='21000000-0000-4000-8000-000000000003'
  ) THEN RAISE EXCEPTION 'Supplier contact identity link missing'; END IF;
END;
$supplier_access$;

DO $supplier_access$
BEGIN
  BEGIN
    INSERT INTO supplier_principal_access (
      id,supplier_id,principal_id,access_role,access_state,granted_by
    ) VALUES (
      '26000000-0000-4000-8000-000000000002',
      '22000000-0000-4000-8000-000000000001',
      '21000000-0000-4000-8000-000000000004',
      'SALES','ACTIVE','21000000-0000-4000-8000-000000000002'
    );
    RAISE EXCEPTION 'Expected non-owner supplier portal grant to be rejected';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$supplier_access$;

INSERT INTO suppliers (id,legal_name,supplier_type,lifecycle_state)
VALUES ('22000000-0000-4000-8000-000000000002','CI Prospect Supplier','HOTEL','PROSPECT');

DO $supplier_access$
BEGIN
  BEGIN
    INSERT INTO supplier_principal_access (
      id,supplier_id,principal_id,access_role,access_state,granted_by
    ) VALUES (
      '26000000-0000-4000-8000-000000000003',
      '22000000-0000-4000-8000-000000000002',
      '21000000-0000-4000-8000-000000000004',
      'SALES','ACTIVE','21000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'Expected inactive supplier portal grant to be rejected';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$supplier_access$;

DO $supplier_access$
BEGIN
  BEGIN
    UPDATE supplier_contacts SET email_normalized='different@example.invalid'
    WHERE id='25000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Expected supplier contact email mismatch to be rejected';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$supplier_access$;

UPDATE suppliers SET lifecycle_state='SUSPENDED',lifecycle_change_reason='CI supplier portal suspension test'
WHERE id='22000000-0000-4000-8000-000000000001';

DO $supplier_access$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM supplier_principal_access
    WHERE id='26000000-0000-4000-8000-000000000001' AND access_state='SUSPENDED'
  ) THEN RAISE EXCEPTION 'Supplier lifecycle suspension did not suspend portal access'; END IF;
  IF EXISTS (
    SELECT 1 FROM supplier_contacts
    WHERE id='25000000-0000-4000-8000-000000000001'
      AND principal_id='21000000-0000-4000-8000-000000000003'
  ) THEN RAISE EXCEPTION 'Supplier contact remained linked after portal suspension'; END IF;
END;
$supplier_access$;

UPDATE supplier_principal_access
SET access_state='REVOKED',revoked_by='21000000-0000-4000-8000-000000000001',revoked_at=now()
WHERE id='26000000-0000-4000-8000-000000000001';

DO $supplier_access$
BEGIN
  IF EXISTS (
    SELECT 1 FROM supplier_principal_access
    WHERE id='26000000-0000-4000-8000-000000000001' AND access_state='ACTIVE'
  ) THEN RAISE EXCEPTION 'Revoked supplier portal access remains active'; END IF;
END;
$supplier_access$;
