-- Run as a non-superuser, non-BYPASSRLS application test role after migrations 001–003.
-- All fixtures are synthetic and rolled back at the end.
BEGIN;

SET LOCAL app.tenant_id = '11111111-1111-4111-8111-111111111111';
SET LOCAL app.actor_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

INSERT INTO organisations (id, legal_name)
VALUES ('11111111-1111-4111-8111-111111111111', 'WORKFLOW TEST TENANT A');
INSERT INTO app_users (id, organisation_id, email, display_name, role, status, mfa_enrolled)
VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  'workflow-a@test.invalid', 'Workflow Test A', 'compliance_officer', 'active', true
);
INSERT INTO workflow_subject_states (organisation_id, subject_id, subject_type, status)
VALUES (
  '11111111-1111-4111-8111-111111111111',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'case_review', 'under_review'
);

-- A state update and its event must roll back together.
SAVEPOINT workflow_rollback_probe;
UPDATE workflow_subject_states SET status = 'approved_for_eligibility_check'
 WHERE organisation_id = '11111111-1111-4111-8111-111111111111'
   AND subject_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
   AND status = 'under_review';
INSERT INTO workflow_events (
  organisation_id, event_id, subject_id, actor_user_id, action,
  from_status, to_status, occurred_at
) VALUES (
  '11111111-1111-4111-8111-111111111111', 'rollback-probe',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'case.review_approved_for_eligibility_check', 'under_review',
  'approved_for_eligibility_check', now()
);
ROLLBACK TO SAVEPOINT workflow_rollback_probe;

DO $$
DECLARE current_status text; event_count integer;
BEGIN
  SELECT status INTO current_status FROM workflow_subject_states
   WHERE subject_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  SELECT count(*) INTO event_count FROM workflow_events WHERE event_id = 'rollback-probe';
  IF current_status <> 'under_review' OR event_count <> 0 THEN
    RAISE EXCEPTION 'ATOMICITY FAILURE: state %, events %', current_status, event_count;
  END IF;
END $$;

-- A successful state/event pair is visible in the tenant transaction.
UPDATE workflow_subject_states SET status = 'approved_for_eligibility_check'
 WHERE organisation_id = '11111111-1111-4111-8111-111111111111'
   AND subject_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
   AND status = 'under_review';
INSERT INTO workflow_events (
  organisation_id, event_id, subject_id, actor_user_id, action,
  from_status, to_status, occurred_at
) VALUES (
  '11111111-1111-4111-8111-111111111111', 'workflow-success',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'case.review_approved_for_eligibility_check', 'under_review',
  'approved_for_eligibility_check', now()
);

-- A second tenant must not see tenant A's workflow rows.
SET LOCAL app.tenant_id = '22222222-2222-4222-8222-222222222222';
SET LOCAL app.actor_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
INSERT INTO organisations (id, legal_name)
VALUES ('22222222-2222-4222-8222-222222222222', 'WORKFLOW TEST TENANT B');
INSERT INTO app_users (id, organisation_id, email, display_name, role, status, mfa_enrolled)
VALUES (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  '22222222-2222-4222-8222-222222222222',
  'workflow-b@test.invalid', 'Workflow Test B', 'compliance_officer', 'active', true
);
INSERT INTO workflow_subject_states (organisation_id, subject_id, subject_type, status)
VALUES (
  '22222222-2222-4222-8222-222222222222',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'case_review', 'staged'
);

DO $$
DECLARE visible_count integer; denied boolean := false;
BEGIN
  SELECT count(*) INTO visible_count FROM workflow_events
   WHERE event_id = 'workflow-success';
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'RLS FAILURE: tenant B read tenant A workflow event';
  END IF;

  BEGIN
    INSERT INTO workflow_events (
      organisation_id, event_id, subject_id, actor_user_id, action,
      from_status, to_status, occurred_at
    ) VALUES (
      '11111111-1111-4111-8111-111111111111', 'cross-tenant-event',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'case.review_held', 'under_review', 'on_hold', now()
    );
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RLS FAILURE: tenant B inserted tenant A event'; END IF;
END $$;

-- Return to tenant A to test the append-only trigger on its visible event row.
SET LOCAL app.tenant_id = '11111111-1111-4111-8111-111111111111';
SET LOCAL app.actor_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

-- History cannot be edited or deleted, even by an otherwise authorised tenant role.
DO $$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    UPDATE workflow_events SET reason = 'tampered'
     WHERE event_id = 'workflow-success';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    -- RLS may deny UPDATE before the append-only trigger is reached.
    denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'AUDIT FAILURE: workflow event was mutable'; END IF;
END $$;

ROLLBACK;
