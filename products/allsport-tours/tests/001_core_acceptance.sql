-- Integration acceptance checks for the ALLSPORT TOURS core migration.
-- Run only against an ephemeral CI database.
\set ON_ERROR_STOP on

INSERT INTO app_principals (id, fortress_subject_id, display_name)
VALUES ('20000000-0000-4000-8000-000000000001', 'ci:allsport-owner', 'CI Owner');

INSERT INTO principal_roles (principal_id, role_id)
SELECT '20000000-0000-4000-8000-000000000001', id
FROM app_roles WHERE role_key = 'OWNER';

INSERT INTO travel_packages (
  id, package_code, internal_name, collection_key, quote_currency
) VALUES (
  '30000000-0000-4000-8000-000000000001',
  'CI-RELEASE-GATE',
  'CI release gate acceptance fixture',
  'DISCOVERY',
  'ZAR'
);

INSERT INTO travel_packages (
  id, package_code, internal_name, collection_key, quote_currency
) VALUES (
  '30000000-0000-4000-8000-000000000002',
  'CI-DRAFT-TARGET',
  'CI draft target for gate-move test',
  'DISCOVERY',
  'ZAR'
);

INSERT INTO package_release_gates (
  id, package_id, gate_key, gate_state, evidence_reference, reviewer_id, reviewed_at
)
SELECT
  gen_random_uuid(),
  '30000000-0000-4000-8000-000000000001',
  gate_key,
  'passed',
  'ci-evidence:' || gate_key,
  '20000000-0000-4000-8000-000000000001',
  now()
FROM unnest(ARRAY[
  'event_authority','ticket_rights','supplier_availability','travel_components',
  'visa_feasibility','insurance','costing','customer_terms','payment_rails','owner_approval'
]) AS gate_key;

UPDATE travel_packages
SET publication_state = 'BOOKABLE',
    release_approved_by = '20000000-0000-4000-8000-000000000001',
    release_approved_at = now(),
    bookable_at = now()
WHERE id = '30000000-0000-4000-8000-000000000001';

DO $$
BEGIN
  BEGIN
    DELETE FROM package_release_gates
    WHERE package_id = '30000000-0000-4000-8000-000000000001'
      AND gate_key = 'ticket_rights';
    RAISE EXCEPTION 'Expected deletion of a BOOKABLE package gate to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    UPDATE package_release_gates
    SET gate_state = 'failed'
    WHERE package_id = '30000000-0000-4000-8000-000000000001'
      AND gate_key = 'ticket_rights';
    RAISE EXCEPTION 'Expected weakening a BOOKABLE package gate to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    UPDATE package_release_gates
    SET package_id = '30000000-0000-4000-8000-000000000002'
    WHERE package_id = '30000000-0000-4000-8000-000000000001'
      AND gate_key = 'ticket_rights';
    RAISE EXCEPTION 'Expected moving a gate out of a BOOKABLE package to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  IF (SELECT count(*) FROM package_release_gates
      WHERE package_id = '30000000-0000-4000-8000-000000000001') <> 10 THEN
    RAISE EXCEPTION 'Expected all ten release gates to remain present';
  END IF;

  IF (SELECT provider FROM payment_transactions LIMIT 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected payment transaction fixture';
  END IF;
END;
$$;

SELECT 'ALLSPORT TOURS PostgreSQL migration and release-gate acceptance passed' AS result;
