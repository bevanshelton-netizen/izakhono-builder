-- Synthetic document-retention RLS and deletion-guard integration test.
-- Run as debt_rls_test after migrations 001–005. All fixtures roll back.
BEGIN;
SET LOCAL app.tenant_id = '11111111-1111-4111-8111-111111111111';
SET LOCAL app.actor_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
INSERT INTO organisations (id, legal_name)
VALUES ('11111111-1111-4111-8111-111111111111', 'RETENTION TEST A');
INSERT INTO app_users (id, organisation_id, email, display_name, role, status, mfa_enrolled)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 '11111111-1111-4111-8111-111111111111',
 'retention-a@test.invalid','Retention A','compliance_officer','active',true);
INSERT INTO mandates (id, organisation_id, reference, status)
VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 '11111111-1111-4111-8111-111111111111','RETENTION-MANDATE','approved');
INSERT INTO accounts (
 id, organisation_id, mandate_id, creditor_reference, debtor_reference_token,
 account_category, currency, principal_amount, verified_balance
) VALUES (
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
 '11111111-1111-4111-8111-111111111111',
 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','RETENTION-ACCOUNT','opaque-retention',
 'commercial_invoice','ZAR',100,100
);
INSERT INTO account_documents (
 id, organisation_id, account_id, object_key, original_filename, content_type,
 size_bytes, sha256, uploaded_by, retention_until, malware_scan_status
) VALUES (
 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
 '11111111-1111-4111-8111-111111111111',
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','private/tenant-a/doc-1','evidence.pdf',
 'application/pdf',10,repeat('a',64),
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',CURRENT_DATE - 1,'clean'
);

DO $$
DECLARE denied boolean := false; n integer;
BEGIN
  -- Tenant B must not see tenant A retention metadata or audit history.
  PERFORM set_config('app.tenant_id','22222222-2222-4222-8222-222222222222',true);
  SELECT count(*) INTO n FROM account_documents;
  IF n <> 0 THEN RAISE EXCEPTION 'RETENTION RLS FAILURE: cross-tenant document visible'; END IF;
  SELECT count(*) INTO n FROM document_retention_events;
  IF n <> 0 THEN RAISE EXCEPTION 'RETENTION RLS FAILURE: cross-tenant retention event visible'; END IF;

  PERFORM set_config('app.tenant_id','11111111-1111-4111-8111-111111111111',true);
  -- Cannot claim deletion without an approval and unique claim identifier.
  BEGIN
    UPDATE account_documents SET deletion_state='deleting'
     WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  EXCEPTION WHEN raise_exception THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RETENTION GUARD FAILURE: unapproved deletion claim accepted'; END IF;

  INSERT INTO document_retention_events (
    organisation_id, document_id, actor_user_id, event_type, approval_id, reason
  ) VALUES (
    '11111111-1111-4111-8111-111111111111',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'retention.approved','approval-test-1','synthetic test'
  );
  UPDATE account_documents
     SET retention_approval_id='approval-test-1', deletion_state='approved_pending'
   WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  INSERT INTO document_retention_events (
    organisation_id, document_id, actor_user_id, event_type, approval_id, claim_id, reason
  ) VALUES (
    '11111111-1111-4111-8111-111111111111',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'retention.deletion_claimed','approval-test-1','claim-test-1','synthetic test'
  );
  UPDATE account_documents
     SET deletion_claim_id='claim-test-1', deletion_state='deleting'
   WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  -- A legal hold cannot race a committed deletion claim.
  denied := false;
  BEGIN
    UPDATE account_documents SET legal_hold=true
     WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  EXCEPTION WHEN raise_exception THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RETENTION GUARD FAILURE: legal hold changed after claim'; END IF;

  denied := false;
  BEGIN
    UPDATE account_documents SET object_key='private/other-object'
     WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  EXCEPTION WHEN raise_exception THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RETENTION GUARD FAILURE: object identity changed after claim'; END IF;

  denied := false;
  BEGIN
    UPDATE document_retention_events SET detail='tampered'
     WHERE claim_id='claim-test-1';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    -- The restricted role may be denied by grants before the append-only trigger.
    denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RETENTION AUDIT FAILURE: immutable event was mutable'; END IF;
END $$;
ROLLBACK;
