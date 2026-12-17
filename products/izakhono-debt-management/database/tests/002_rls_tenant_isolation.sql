-- IZAKHONO DEBT OS tenant RLS smoke test.
-- Run only against a disposable PostgreSQL database after 001_initial_schema.sql.
-- Execute as the intended non-superuser, non-BYPASSRLS application/migration test role.
-- The test rolls back all fixtures.
BEGIN;

DO $$
DECLARE
  tenant_a uuid := gen_random_uuid();
  tenant_b uuid := gen_random_uuid();
  visible_count integer;
  denied boolean := false;
BEGIN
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
