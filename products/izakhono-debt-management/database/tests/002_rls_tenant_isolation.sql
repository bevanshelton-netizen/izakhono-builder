-- IZAKHONO DEBT OS tenant RLS smoke test.
-- Run only against a disposable PostgreSQL database after both schema migrations.
-- Execute as the intended non-superuser, non-BYPASSRLS application test role.
-- The test rolls back all fixtures.
BEGIN;

DO $$
DECLARE
  tenant_a uuid := gen_random_uuid();
  tenant_b uuid := gen_random_uuid();
  visible_count integer;
  denied boolean := false;
  forced_rls_count integer;
  policy_count integer;
  bypasses_rls boolean;
BEGIN
  -- CI must exercise a restricted runtime-like role, not a superuser or BYPASSRLS role.
  SELECT rolsuper OR rolbypassrls INTO bypasses_rls
    FROM pg_roles WHERE rolname = current_user;
  IF bypasses_rls IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'RLS TEST INVALID: role % is privileged or missing', current_user;
  END IF;

  -- All workflow history tables must force RLS and expose a tenant policy.
  SELECT count(*) INTO forced_rls_count
    FROM pg_class
    WHERE relname IN ('creditor_onboarding','creditor_onboarding_events','mandate_workflow_events','case_review_events')
      AND relforcerowsecurity;
  SELECT count(*) INTO policy_count
    FROM pg_policies
    WHERE schemaname = current_schema()
      AND tablename IN ('creditor_onboarding','creditor_onboarding_events','mandate_workflow_events','case_review_events')
      AND policyname LIKE '%tenant_policy';
  IF forced_rls_count <> 4 OR policy_count <> 4 THEN
    RAISE EXCEPTION 'RLS FAILURE: workflow history policy coverage incomplete (forced %, policies %)', forced_rls_count, policy_count;
  END IF;

  PERFORM set_config('app.tenant_id', tenant_a::text, true);
  INSERT INTO organisations (id, legal_name) VALUES (tenant_a, 'RLS TEST A');
  PERFORM set_config('app.tenant_id', tenant_b::text, true);
  INSERT INTO organisations (id, legal_name) VALUES (tenant_b, 'RLS TEST B');

  -- Tenant B must not read Tenant A.
  SELECT count(*) INTO visible_count FROM organisations WHERE id = tenant_a;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'RLS FAILURE: tenant B read tenant A organisation';
  END IF;

  -- A mismatched tenant write must be rejected by WITH CHECK.
  BEGIN
    INSERT INTO organisations (id, legal_name) VALUES (gen_random_uuid(), 'CROSS TENANT WRITE');
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'RLS FAILURE: tenant B inserted a row outside tenant B scope';
  END IF;

  -- Verify tenant B sees only its own organisation.
  SELECT count(*) INTO visible_count FROM organisations;
  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'RLS FAILURE: tenant B expected one visible organisation, got %', visible_count;
  END IF;
END $$;

ROLLBACK;
