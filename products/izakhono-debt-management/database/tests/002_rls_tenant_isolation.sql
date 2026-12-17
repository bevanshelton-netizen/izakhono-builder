-- IZAKHONO DEBT OS tenant RLS and reporting-query smoke test.
-- Run only against a disposable PostgreSQL database after both schema migrations.
-- Execute as the intended non-superuser, non-BYPASSRLS application test role.
-- The test rolls back all fixtures.
BEGIN;

DO $$
DECLARE
  tenant_a uuid := gen_random_uuid();
  tenant_b uuid := gen_random_uuid();
  actor_a uuid := gen_random_uuid();
  actor_b uuid := gen_random_uuid();
  mandate_a uuid := gen_random_uuid();
  mandate_b uuid := gen_random_uuid();
  account_a uuid := gen_random_uuid();
  account_b uuid := gen_random_uuid();
  case_a uuid := gen_random_uuid();
  case_b uuid := gen_random_uuid();
  visible_count integer;
  report_count integer;
  report_balance numeric;
  report_paid numeric;
  denied boolean := false;
  forced_rls_count integer;
  policy_count integer;
  bypasses_rls boolean;
BEGIN
  SELECT rolsuper OR rolbypassrls INTO bypasses_rls
    FROM pg_roles WHERE rolname = current_user;
  IF bypasses_rls IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'RLS TEST INVALID: role % is privileged or missing', current_user;
  END IF;

  -- All creditor tables, including workflow history, must force RLS and define a tenant policy.
  SELECT count(*) INTO forced_rls_count
    FROM pg_class
    WHERE relnamespace = current_schema()::regnamespace
      AND relname = ANY(ARRAY[
        'organisations','app_users','mandates','accounts','cases','account_documents',
        'ledger_entries','disputes','payment_receipts','audit_events',
        'creditor_onboarding','creditor_onboarding_events','mandate_workflow_events','case_review_events'
      ])
      AND relforcerowsecurity;
  SELECT count(*) INTO policy_count
    FROM pg_policies
    WHERE schemaname = current_schema()
      AND tablename = ANY(ARRAY[
        'organisations','app_users','mandates','accounts','cases','account_documents',
        'ledger_entries','disputes','payment_receipts','audit_events',
        'creditor_onboarding','creditor_onboarding_events','mandate_workflow_events','case_review_events'
      ])
      AND policyname LIKE '%tenant_policy';
  IF forced_rls_count <> 14 OR policy_count <> 14 THEN
    RAISE EXCEPTION 'RLS FAILURE: expected 14 protected tables/policies (forced %, policies %)', forced_rls_count, policy_count;
  END IF;

  -- Create isolated synthetic records for both tenants.
  PERFORM set_config('app.tenant_id', tenant_a::text, true);
  PERFORM set_config('app.actor_id', actor_a::text, true);
  INSERT INTO organisations (id, legal_name) VALUES (tenant_a, 'RLS TEST A');
  INSERT INTO app_users (id, organisation_id, email, display_name, role, status, mfa_enrolled)
    VALUES (actor_a, tenant_a, actor_a::text || '@test.invalid', 'RLS ACTOR A', 'creditor_admin', 'active', true);
  INSERT INTO mandates (id, organisation_id, reference, status)
    VALUES (mandate_a, tenant_a, 'RLS-MANDATE-A', 'approved');
  INSERT INTO accounts (
    id, organisation_id, mandate_id, creditor_reference, debtor_reference_token,
    account_category, currency, principal_amount, verified_balance
  ) VALUES (
    account_a, tenant_a, mandate_a, 'RLS-ACCOUNT-A', 'opaque-a',
    'commercial_invoice', 'ZAR', 150.00, 125.00
  );
  INSERT INTO cases (id, organisation_id, account_id, workflow_status)
    VALUES (case_a, tenant_a, account_a, 'engagement');
  INSERT INTO ledger_entries (
    organisation_id, account_id, entry_type, amount, currency, source_reference
  ) VALUES (tenant_a, account_a, 'payment', 25.00, 'ZAR', 'RLS-PAYMENT-A');

  PERFORM set_config('app.tenant_id', tenant_b::text, true);
  PERFORM set_config('app.actor_id', actor_b::text, true);
  INSERT INTO organisations (id, legal_name) VALUES (tenant_b, 'RLS TEST B');
  INSERT INTO app_users (id, organisation_id, email, display_name, role, status, mfa_enrolled)
    VALUES (actor_b, tenant_b, actor_b::text || '@test.invalid', 'RLS ACTOR B', 'creditor_admin', 'active', true);
  INSERT INTO mandates (id, organisation_id, reference, status)
    VALUES (mandate_b, tenant_b, 'RLS-MANDATE-B', 'approved');
  INSERT INTO accounts (
    id, organisation_id, mandate_id, creditor_reference, debtor_reference_token,
    account_category, currency, principal_amount, verified_balance
  ) VALUES (
    account_b, tenant_b, mandate_b, 'RLS-ACCOUNT-B', 'opaque-b',
    'commercial_invoice', 'ZAR', 300.00, 275.00
  );
  INSERT INTO cases (id, organisation_id, account_id, workflow_status)
    VALUES (case_b, tenant_b, account_b, 'engagement');
  INSERT INTO ledger_entries (
    organisation_id, account_id, entry_type, amount, currency, source_reference
  ) VALUES (tenant_b, account_b, 'payment', 25.00, 'ZAR', 'RLS-PAYMENT-B');

  -- Tenant B cannot read tenant A organisation, case, account or ledger rows.
  SELECT count(*) INTO visible_count FROM organisations WHERE id = tenant_a;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'RLS FAILURE: tenant B read tenant A organisation'; END IF;
  SELECT count(*) INTO visible_count FROM cases WHERE organisation_id = tenant_a;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'RLS FAILURE: tenant B read tenant A case'; END IF;
  SELECT count(*) INTO visible_count FROM accounts WHERE organisation_id = tenant_a;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'RLS FAILURE: tenant B read tenant A account'; END IF;
  SELECT count(*) INTO visible_count FROM ledger_entries WHERE organisation_id = tenant_a;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'RLS FAILURE: tenant B read tenant A ledger'; END IF;

  -- Execute the same aggregate shape used by the creditor reporting adapter.
  SELECT count(*), COALESCE(SUM(a.verified_balance), 0), COALESCE(SUM(payments.paid_amount), 0)
    INTO report_count, report_balance, report_paid
    FROM cases AS c
    INNER JOIN accounts AS a
      ON a.id = c.account_id AND a.organisation_id = c.organisation_id
    LEFT JOIN LATERAL (
      SELECT SUM(le.amount) AS paid_amount
      FROM ledger_entries AS le
      WHERE le.account_id = a.id
        AND le.organisation_id = c.organisation_id
        AND le.entry_type = 'payment'
        AND le.created_at >= CURRENT_DATE - INTERVAL '1 day'
        AND le.created_at < CURRENT_DATE + INTERVAL '1 day'
    ) AS payments ON true
    WHERE c.organisation_id = tenant_b
      AND c.created_at >= CURRENT_DATE - INTERVAL '1 day'
      AND c.created_at < CURRENT_DATE + INTERVAL '1 day';
  IF report_count <> 1 OR report_balance <> 275.00 OR report_paid <> 25.00 THEN
    RAISE EXCEPTION 'REPORT RLS FAILURE: expected tenant B only (count %, balance %, paid %)', report_count, report_balance, report_paid;
  END IF;

  -- A mismatched tenant write must be rejected by WITH CHECK.
  BEGIN
    INSERT INTO organisations (id, legal_name) VALUES (gen_random_uuid(), 'CROSS TENANT WRITE');
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RLS FAILURE: tenant B inserted outside its scope'; END IF;

  -- A cross-tenant audit write is rejected; a correctly scoped one succeeds.
  denied := false;
  BEGIN
    INSERT INTO audit_events (
      organisation_id, actor_user_id, action, object_type, outcome, request_id
    ) VALUES (tenant_a, actor_a, 'creditor.report_generated', 'creditor_report', 'success', 'cross-tenant');
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RLS FAILURE: tenant B inserted tenant A audit event'; END IF;

  INSERT INTO audit_events (
    organisation_id, actor_user_id, action, object_type, outcome, request_id
  ) VALUES (tenant_b, actor_b, 'creditor.report_generated', 'creditor_report', 'success', 'tenant-b-report');

  SELECT count(*) INTO visible_count FROM organisations;
  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'RLS FAILURE: tenant B expected one visible organisation, got %', visible_count;
  END IF;
END $$;

ROLLBACK;
