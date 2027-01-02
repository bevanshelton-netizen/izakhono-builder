-- Acceptance checks for migration 003. Run only against disposable CI PostgreSQL.
\set ON_ERROR_STOP on

INSERT INTO app_principals (id, fortress_subject_id, display_name, email_normalized)
VALUES
 ('31000000-0000-4000-8000-000000000001','ci:group-owner','Group CI Owner',NULL),
 ('31000000-0000-4000-8000-000000000002','ci:group-customer','Group CI Customer','group-customer@example.invalid'),
 ('31000000-0000-4000-8000-000000000003','ci:group-invitee','Group CI Invitee','invitee@example.invalid');

INSERT INTO principal_roles (principal_id, role_id)
SELECT '31000000-0000-4000-8000-000000000001', id FROM app_roles WHERE role_key = 'OWNER';
INSERT INTO principal_roles (principal_id, role_id)
SELECT '31000000-0000-4000-8000-000000000002', id FROM app_roles WHERE role_key = 'CUSTOMER';
INSERT INTO principal_roles (principal_id, role_id)
SELECT '31000000-0000-4000-8000-000000000003', id FROM app_roles WHERE role_key = 'CUSTOMER';

INSERT INTO customer_consents (
 id, principal_id, purpose_key, consent_state, privacy_notice_version, capture_source
) VALUES (
 '32000000-0000-4000-8000-000000000001',
 '31000000-0000-4000-8000-000000000002',
 'SERVICE_PROCESSING','GRANTED','privacy-v1','CUSTOMER_PORTAL'
);

INSERT INTO customer_consents (
 id, principal_id, purpose_key, consent_state, privacy_notice_version, capture_source
) VALUES (
 '32000000-0000-4000-8000-000000000002',
 '31000000-0000-4000-8000-000000000003',
 'GROUP_SHARING','GRANTED','privacy-v1','CUSTOMER_PORTAL'
);

DO $accept$
BEGIN
  BEGIN
    UPDATE customer_consents
    SET consent_state = 'WITHDRAWN', withdrawn_at = now()
    WHERE id = '32000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Expected consent history mutation to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$accept$;

INSERT INTO trip_groups (
 id, group_reference, group_name, organiser_principal_id, target_size
) VALUES (
 '33000000-0000-4000-8000-000000000001',
 'CI-GROUP-001','CI Supporters Group','31000000-0000-4000-8000-000000000002',12
);

INSERT INTO group_invitations (
 id, group_id, invited_email_normalized, invited_name, token_sha256,
 invitation_state, expires_at, invited_by
) VALUES (
 '34000000-0000-4000-8000-000000000001',
 '33000000-0000-4000-8000-000000000001','invitee@example.invalid','CI Invitee',
 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
 'PENDING',now() + interval '2 days','31000000-0000-4000-8000-000000000002'
);

UPDATE group_invitations SET invitation_state = 'SENT'
WHERE id = '34000000-0000-4000-8000-000000000001';

UPDATE group_invitations
SET invitation_state = 'ACCEPTED',
    accepted_by = '31000000-0000-4000-8000-000000000003',
    accepted_at = now()
WHERE id = '34000000-0000-4000-8000-000000000001';

INSERT INTO trip_group_members (
 group_id, principal_id, invited_email, member_name, member_state, joined_at
) VALUES (
 '33000000-0000-4000-8000-000000000001',
 '31000000-0000-4000-8000-000000000003','invitee@example.invalid',
 'CI Invitee','JOINED',now()
);


INSERT INTO group_invitations (
 id, group_id, invited_email_normalized, invited_name, token_sha256,
 invitation_state, expires_at, invited_by
) VALUES (
 '34000000-0000-4000-8000-000000000002',
 '33000000-0000-4000-8000-000000000001','different@example.invalid','Wrong Invitee',
 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
 'PENDING',now() + interval '2 days','31000000-0000-4000-8000-000000000002'
);
UPDATE group_invitations SET invitation_state = 'SENT'
WHERE id = '34000000-0000-4000-8000-000000000002';

DO $accept$
BEGIN
  BEGIN
    UPDATE group_invitations
    SET invitation_state = 'ACCEPTED',
        accepted_by = '31000000-0000-4000-8000-000000000003',
        accepted_at = now()
    WHERE id = '34000000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'Expected invitation email identity mismatch to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$accept$;

INSERT INTO travel_payment_schedules (
 id, group_id, milestone_key, description, amount, currency_code,
 due_at, supplier_due_at, schedule_state, created_by
) VALUES (
 '35000000-0000-4000-8000-000000000001',
 '33000000-0000-4000-8000-000000000001','DEPOSIT',
 'Group deposit milestone',12000.00,'ZAR',
 now() + interval '7 days',now() + interval '10 days','PLANNED',
 '31000000-0000-4000-8000-000000000001'
);

DO $accept$
BEGIN
  BEGIN
    UPDATE travel_payment_schedules
    SET funded_amount = 12000.00, schedule_state = 'FUNDED'
    WHERE id = '35000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Expected funding without a succeeded payment ledger entry to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$accept$;

INSERT INTO payment_transactions (
 id, group_id, payer_principal_id, provider_transaction_reference, idempotency_key, amount,
 currency_code, transaction_state, provider_event_reference, initiated_at, settled_at
) VALUES (
 '38000000-0000-4000-8000-000000000001',
 '33000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',
 'CI-IKHOKHA-TXN-001','ci-idempotency-group-001',12000.00,'ZAR','SUCCEEDED','CI-IKHOKHA-EVENT-001',now(),now()
);


INSERT INTO contribution_ledger (
 id, group_id, member_name, entry_type, amount, currency_code,
 payment_transaction_id, reference_note, recorded_by
) VALUES (
 '3b000000-0000-4000-8000-000000000001',
 '33000000-0000-4000-8000-000000000001','CI Invitee','RECEIVED',
 12000.00,'ZAR','38000000-0000-4000-8000-000000000001',
 'CI verified contribution','31000000-0000-4000-8000-000000000001'
);

INSERT INTO travel_schedule_funding (
 id, schedule_id, payment_transaction_id, amount, currency_code, funding_state, recorded_by
) VALUES (
 '39000000-0000-4000-8000-000000000001',
 '35000000-0000-4000-8000-000000000001',
 '38000000-0000-4000-8000-000000000001',12000.00,'ZAR','SETTLED',
 '31000000-0000-4000-8000-000000000001'
);


INSERT INTO customer_enquiries (
 id, enquiry_reference, principal_id, contact_name, contact_email, consent_recorded_at, privacy_notice_version
) VALUES (
 '3a000000-0000-4000-8000-000000000001','CI-ENQUIRY-001',
 '31000000-0000-4000-8000-000000000002','Group CI Customer',
 'group-customer@example.invalid',now(),'privacy-v1'
);

INSERT INTO customer_support_cases (
 id, case_reference, principal_id, enquiry_id, case_category, severity, subject
) VALUES (
 '36000000-0000-4000-8000-000000000001',
 'CI-SUPPORT-001','31000000-0000-4000-8000-000000000002',
 '3a000000-0000-4000-8000-000000000001',
 'GENERAL','NORMAL','CI customer support case'
);

INSERT INTO customer_support_messages (
 id, case_id, author_principal_id, visibility, message_body
) VALUES (
 '37000000-0000-4000-8000-000000000001',
 '36000000-0000-4000-8000-000000000001',
 '31000000-0000-4000-8000-000000000001','CUSTOMER_VISIBLE',
 'Your enquiry is being reviewed.'
);

DO $accept$
BEGIN
  IF (SELECT count(*) FROM customer_consents WHERE principal_id = '31000000-0000-4000-8000-000000000002') <> 1 THEN
    RAISE EXCEPTION 'Customer consent record missing';
  END IF;
  IF (SELECT invitation_state FROM group_invitations WHERE id = '34000000-0000-4000-8000-000000000001') <> 'ACCEPTED' THEN
    RAISE EXCEPTION 'Group invitation acceptance missing';
  END IF;
  IF (SELECT schedule_state FROM travel_payment_schedules WHERE id = '35000000-0000-4000-8000-000000000001') <> 'FUNDED' THEN
    RAISE EXCEPTION 'Planned GroupPay schedule state changed unexpectedly';
  END IF;
  IF (SELECT count(*) FROM contribution_ledger WHERE payment_transaction_id = '38000000-0000-4000-8000-000000000001' AND entry_type = 'RECEIVED') <> 1 THEN
    RAISE EXCEPTION 'Group contribution attribution missing';
  END IF;
  IF (SELECT count(*) FROM customer_support_messages WHERE case_id = '36000000-0000-4000-8000-000000000001') <> 1 THEN
    RAISE EXCEPTION 'Customer support message missing';
  END IF;
END;
$accept$;

SELECT 'ALLSPORT TOURS customer and group travel acceptance passed' AS result;
