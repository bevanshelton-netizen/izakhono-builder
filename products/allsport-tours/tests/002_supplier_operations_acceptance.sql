-- Acceptance checks for migration 002. Run only against disposable CI PostgreSQL.
\set ON_ERROR_STOP on

INSERT INTO countries (country_code, country_name) VALUES ('ZA','South Africa');

INSERT INTO app_principals (id, fortress_subject_id, display_name)
VALUES
 ('21000000-0000-4000-8000-000000000001','ci:supplier-owner','Supplier CI Owner'),
 ('21000000-0000-4000-8000-000000000002','ci:supplier-reviewer','Supplier CI Reviewer');

INSERT INTO principal_roles (principal_id, role_id)
SELECT '21000000-0000-4000-8000-000000000001', id FROM app_roles WHERE role_key = 'OWNER';
INSERT INTO principal_roles (principal_id, role_id)
SELECT '21000000-0000-4000-8000-000000000002', id FROM app_roles WHERE role_key = 'SUPPLIER_REVIEWER';

DO $test$
BEGIN
  BEGIN
    INSERT INTO suppliers (id, legal_name, supplier_type, country_code, lifecycle_state)
    VALUES ('22000000-0000-4000-8000-000000000002','Invalid Initial State (CI)','DMC','ZA','ACTIVE');
    RAISE EXCEPTION 'Expected supplier creation outside PROSPECT to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$test$;

INSERT INTO suppliers (id, legal_name, supplier_type, country_code)
VALUES ('22000000-0000-4000-8000-000000000001','Example Travel Services (CI)','DMC','ZA');

DO $$
BEGIN
  BEGIN
    UPDATE suppliers SET lifecycle_state = 'ACTIVE', lifecycle_change_reason = 'Supplier activated within approved scope'
    WHERE id = '22000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Expected lifecycle skip to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$$;

UPDATE suppliers SET lifecycle_state = 'CONTACTED', lifecycle_change_reason = 'Initial supplier contact sent'
WHERE id = '22000000-0000-4000-8000-000000000001';
UPDATE suppliers SET lifecycle_state = 'RESPONDED', lifecycle_change_reason = 'Supplier responded to initial outreach'
WHERE id = '22000000-0000-4000-8000-000000000001';
UPDATE suppliers SET lifecycle_state = 'DOCUMENTS_REQUESTED', lifecycle_change_reason = 'Requested registration and operating evidence'
WHERE id = '22000000-0000-4000-8000-000000000001';
UPDATE suppliers SET lifecycle_state = 'UNDER_REVIEW', lifecycle_change_reason = 'Received evidence for verification'
WHERE id = '22000000-0000-4000-8000-000000000001';

INSERT INTO supplier_evidence (
 id, supplier_id, evidence_type, private_object_key, sha256_hex,
 expires_at, review_state, reviewed_by, reviewed_at
) VALUES (
 '23000000-0000-4000-8000-000000000001',
 '22000000-0000-4000-8000-000000000001',
 'BUSINESS_REGISTRATION','private/ci/supplier-registration','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
 CURRENT_DATE + 365,'accepted','21000000-0000-4000-8000-000000000002',now()
);

UPDATE suppliers SET lifecycle_state = 'VERIFIED', lifecycle_change_reason = 'Accepted current business registration evidence'
WHERE id = '22000000-0000-4000-8000-000000000001';


DO $test$
BEGIN
  BEGIN
    INSERT INTO supplier_approvals (
      id, supplier_id, service_scope, territory_country_code, approval_state,
      evidence_reference, approved_by, approved_at, valid_from, valid_until
    ) VALUES (
      '24000000-0000-4000-8000-000000000002',
      '22000000-0000-4000-8000-000000000001',
      'DESTINATION_MANAGEMENT','ZA','APPROVED',
      'ci:unauthorised-approval','21000000-0000-4000-8000-000000000002',now(),
      CURRENT_DATE,CURRENT_DATE + 180
    );
    RAISE EXCEPTION 'Expected non-owner supplier appointment approval to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$test$;

INSERT INTO supplier_approvals (
 id, supplier_id, service_scope, territory_country_code, approval_state,
 evidence_reference, approved_by, approved_at, valid_from, valid_until
) VALUES (
 '24000000-0000-4000-8000-000000000001',
 '22000000-0000-4000-8000-000000000001',
 'DESTINATION_MANAGEMENT','ZA','APPROVED',
 'ci:written-owner-approval','21000000-0000-4000-8000-000000000001',now(),
 CURRENT_DATE,CURRENT_DATE + 180
);

UPDATE suppliers SET lifecycle_state = 'APPROVED', lifecycle_change_reason = 'Owner approved scoped supplier relationship'
WHERE id = '22000000-0000-4000-8000-000000000001';
UPDATE suppliers SET lifecycle_state = 'ACTIVE', lifecycle_change_reason = 'Supplier activated within approved scope'
WHERE id = '22000000-0000-4000-8000-000000000001';

INSERT INTO supplier_contacts (
 id, supplier_id, contact_name, email_normalized, contact_scope, authorised_signatory
) VALUES (
 '25000000-0000-4000-8000-000000000001',
 '22000000-0000-4000-8000-000000000001',
 'CI Supplier Contact','supplier-ci@example.invalid','SALES',true
);

INSERT INTO supplier_rate_cards (
 id, supplier_id, service_code, service_description, rate_basis, currency_code,
 unit_rate, rate_state, valid_from, valid_until, written_terms_reference, reviewed_by, reviewed_at
) VALUES (
 '26000000-0000-4000-8000-000000000001',
 '22000000-0000-4000-8000-000000000001',
 'CITY_TRANSFER','Airport to hotel transfer','PER_VEHICLE','ZAR',
 850.00,'VERIFIED',CURRENT_DATE,CURRENT_DATE + 90,
 'ci:rate-agreement','21000000-0000-4000-8000-000000000001',now()
);

INSERT INTO supplier_quote_requests (
 id, request_reference, supplier_id, requested_by, service_scope, travel_start, travel_end,
 party_size, requested_currency, request_state, sent_at
) VALUES (
 '27000000-0000-4000-8000-000000000001',
 'CI-SUPPLIER-QUOTE-001','22000000-0000-4000-8000-000000000001',
 '21000000-0000-4000-8000-000000000001','Airport transfer',
 CURRENT_DATE + 30,CURRENT_DATE + 30,12,'ZAR','SENT',now()
);

INSERT INTO supplier_quote_responses (
 id, request_id, response_version, supplier_quote_reference, response_currency,
 response_state, availability_state, valid_until, submitted_by_contact_id
) VALUES (
 '28000000-0000-4000-8000-000000000001',
 '27000000-0000-4000-8000-000000000001',1,'CI-Q-001','ZAR',
 'SUBMITTED','AVAILABLE',now() + interval '3 days',
 '25000000-0000-4000-8000-000000000001'
);

INSERT INTO supplier_quote_response_lines (
 id, response_id, service_code, description, quantity, unit_rate, line_total, currency_code
) VALUES (
 '29000000-0000-4000-8000-000000000001',
 '28000000-0000-4000-8000-000000000001','CITY_TRANSFER','Transfer vehicle',
 1,850.00,850.00,'ZAR'
);

DO $$
BEGIN
  IF (SELECT lifecycle_state FROM suppliers WHERE id = '22000000-0000-4000-8000-000000000001') <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Supplier lifecycle did not reach ACTIVE';
  END IF;
  IF (SELECT count(*) FROM supplier_lifecycle_events WHERE supplier_id = '22000000-0000-4000-8000-000000000001') <> 7 THEN
    RAISE EXCEPTION 'Expected seven supplier lifecycle history records';
  END IF;
  IF (SELECT count(*) FROM supplier_quote_response_lines WHERE response_id = '28000000-0000-4000-8000-000000000001') <> 1 THEN
    RAISE EXCEPTION 'Supplier quote response line missing';
  END IF;
END;
$$;

SELECT 'ALLSPORT TOURS supplier operations acceptance passed' AS result;
