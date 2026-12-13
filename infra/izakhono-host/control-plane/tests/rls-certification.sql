-- Manual certification suite for a newly provisioned, isolated IZAKHONO HOST test database.
-- psql variable required: app_role (non-owner, NOSUPERUSER, NOBYPASSRLS).
-- This script wraps fixtures in a transaction and rolls them back.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO izakhono_host.tenants (id,slug,display_name,status)
VALUES
 ('a1000000-0000-4000-8000-000000000001','cert-tenant-a','RLS Certification A','active'),
 ('a1000000-0000-4000-8000-000000000002','cert-tenant-b','RLS Certification B','active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO izakhono_host.tenant_memberships (tenant_id,user_id,role,status)
VALUES
 ('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','owner','active'),
 ('a1000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','owner','active'),
 ('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000003','viewer','suspended')
ON CONFLICT (tenant_id,user_id) DO NOTHING;

INSERT INTO izakhono_host.projects (id,tenant_id,slug,name,status,created_by)
VALUES
 ('a3000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','cert-project-a','Certification Project A','draft','a2000000-0000-4000-8000-000000000001'),
 ('a3000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000002','cert-project-b','Certification Project B','draft','a2000000-0000-4000-8000-000000000002')
ON CONFLICT (id) DO NOTHING;

INSERT INTO izakhono_host.audit_events
(tenant_id,project_id,actor_user_id,event_type,outcome,request_id,details)
VALUES
 ('a1000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','cert.seed','recorded','rls-seed-a','{"fixture":true}'),
 ('a1000000-0000-4000-8000-000000000002','a3000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','cert.seed','recorded','rls-seed-b','{"fixture":true}');

SET ROLE :"app_role";

-- Do not inherit a caller/session identity: prove the unset state explicitly.
SELECT set_config('app.izakhono.user_id','',true);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'FAIL: app role is superuser or BYPASSRLS';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
             JOIN pg_roles r ON r.oid=c.relowner
             WHERE n.nspname='izakhono_host' AND c.relname IN ('tenants','tenant_memberships','projects','audit_events')
               AND r.rolname=current_user) THEN
    RAISE EXCEPTION 'FAIL: app role owns protected HOST tables';
  END IF;
  IF pg_has_role(current_user,'pg_read_all_data','member') THEN
    RAISE EXCEPTION 'FAIL: app role is a member of pg_read_all_data';
  END IF;
  IF NOT has_schema_privilege(current_user,'izakhono_host','USAGE') THEN
    RAISE EXCEPTION 'FAIL: app role lacks HOST schema USAGE';
  END IF;
  IF NOT has_table_privilege(current_user,'izakhono_host.tenants','SELECT')
     OR NOT has_table_privilege(current_user,'izakhono_host.tenant_memberships','SELECT')
     OR NOT has_table_privilege(current_user,'izakhono_host.projects','SELECT')
     OR NOT has_table_privilege(current_user,'izakhono_host.audit_events','SELECT') THEN
    RAISE EXCEPTION 'FAIL: app role lacks required SELECT privileges';
  END IF;
  IF NOT has_table_privilege(current_user,'izakhono_host.audit_events','INSERT') THEN
    RAISE EXCEPTION 'FAIL: app role lacks required audit INSERT privilege';
  END IF;
END $$;

DO $$
BEGIN
  IF (SELECT count(*) FROM izakhono_host.tenant_memberships) <> 0 THEN
    RAISE EXCEPTION 'FAIL: missing identity exposed memberships';
  END IF;
  IF (SELECT count(*) FROM izakhono_host.tenants) <> 0 THEN
    RAISE EXCEPTION 'FAIL: missing identity exposed tenants';
  END IF;
  IF (SELECT count(*) FROM izakhono_host.projects) <> 0 THEN
    RAISE EXCEPTION 'FAIL: missing identity exposed projects';
  END IF;
  IF (SELECT count(*) FROM izakhono_host.audit_events) <> 0 THEN
    RAISE EXCEPTION 'FAIL: missing identity exposed audit events';
  END IF;
END $$;

SELECT set_config('app.izakhono.user_id','a2000000-0000-4000-8000-000000000001',true);

DO $$
BEGIN
  IF (SELECT count(*) FROM izakhono_host.tenant_memberships) <> 1 THEN
    RAISE EXCEPTION 'FAIL: user A membership is not scoped';
  END IF;
  IF (SELECT count(*) FROM izakhono_host.tenants) <> 1 THEN
    RAISE EXCEPTION 'FAIL: user A tenant visibility is not scoped';
  END IF;
  IF EXISTS (SELECT 1 FROM izakhono_host.tenants WHERE id='a1000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FAIL: user A can read tenant B';
  END IF;
  IF (SELECT count(*) FROM izakhono_host.projects) <> 1 THEN
    RAISE EXCEPTION 'FAIL: user A project visibility is not scoped';
  END IF;
  IF EXISTS (SELECT 1 FROM izakhono_host.projects WHERE tenant_id='a1000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FAIL: user A can read tenant B project';
  END IF;
  IF (SELECT count(*) FROM izakhono_host.audit_events) <> 1 THEN
    RAISE EXCEPTION 'FAIL: user A audit visibility is not scoped';
  END IF;
  IF EXISTS (SELECT 1 FROM izakhono_host.audit_events WHERE tenant_id='a1000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FAIL: user A can read tenant B audit event';
  END IF;
END $$;

DO $$
BEGIN
  INSERT INTO izakhono_host.audit_events (tenant_id,project_id,actor_user_id,event_type,outcome,request_id)
  VALUES ('a1000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001',
          'a2000000-0000-4000-8000-000000000001','cert.allowed','recorded','rls-positive-insert');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL: valid active-member audit insert did not return a row';
  END IF;
  BEGIN
    INSERT INTO izakhono_host.audit_events (tenant_id,actor_user_id,event_type,outcome)
    VALUES ('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002','cert.mismatch','failure');
    RAISE EXCEPTION 'FAIL: mismatched actor audit insert was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: mismatched actor audit insert denied';
  END;
  BEGIN
    INSERT INTO izakhono_host.audit_events (tenant_id,actor_user_id,event_type,outcome)
    VALUES ('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000003','cert.suspended','failure');
    RAISE EXCEPTION 'FAIL: suspended member audit insert was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: suspended member audit insert denied';
  END;
END $$;

DO $$
BEGIN
  IF has_table_privilege(current_user,'izakhono_host.audit_events','UPDATE')
     OR has_table_privilege(current_user,'izakhono_host.audit_events','DELETE')
     OR has_table_privilege(current_user,'izakhono_host.audit_events','TRUNCATE') THEN
    RAISE EXCEPTION 'FAIL: app role has audit mutation privileges';
  END IF;
  IF has_table_privilege(current_user,'izakhono_host.tenants','INSERT')
     OR has_table_privilege(current_user,'izakhono_host.tenants','UPDATE')
     OR has_table_privilege(current_user,'izakhono_host.tenants','DELETE')
     OR has_table_privilege(current_user,'izakhono_host.tenants','TRUNCATE')
     OR has_table_privilege(current_user,'izakhono_host.tenant_memberships','INSERT')
     OR has_table_privilege(current_user,'izakhono_host.tenant_memberships','UPDATE')
     OR has_table_privilege(current_user,'izakhono_host.tenant_memberships','DELETE')
     OR has_table_privilege(current_user,'izakhono_host.tenant_memberships','TRUNCATE')
     OR has_table_privilege(current_user,'izakhono_host.projects','INSERT')
     OR has_table_privilege(current_user,'izakhono_host.projects','UPDATE')
     OR has_table_privilege(current_user,'izakhono_host.projects','DELETE')
     OR has_table_privilege(current_user,'izakhono_host.projects','TRUNCATE') THEN
    RAISE EXCEPTION 'FAIL: app role has metadata mutation privileges';
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
