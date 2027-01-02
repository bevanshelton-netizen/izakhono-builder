-- FORTRESS recursive onion-cycle evidence journal.
-- Apply through the IZAKHONO PostgreSQL migration controller, not ad hoc.
CREATE TABLE IF NOT EXISTS fortress_cycle_journal (
  tenant_id text NOT NULL,
  actor_id text NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  cycle_number integer NOT NULL CHECK (cycle_number > 0),
  event_type text NOT NULL CHECK (event_type IN ('CYCLE_CREATED','PHASE_RECORDED','LAYER_REOPENED','CYCLE_COMPLETED')),
  occurred_at timestamptz NOT NULL,
  state_json jsonb NOT NULL,
  evidence_json jsonb,
  completed_cycle_json jsonb,
  previous_hash char(64) NOT NULL,
  entry_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sequence),
  UNIQUE (tenant_id, entry_hash)
);
ALTER TABLE fortress_cycle_journal ADD COLUMN IF NOT EXISTS evidence_json jsonb;
ALTER TABLE fortress_cycle_journal ADD COLUMN IF NOT EXISTS completed_cycle_json jsonb;

CREATE INDEX IF NOT EXISTS fortress_cycle_journal_cycle_idx
  ON fortress_cycle_journal (tenant_id, cycle_number, sequence);

ALTER TABLE fortress_cycle_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_cycle_journal FORCE ROW LEVEL SECURITY;
-- Every request transaction must set app.tenant_id after authenticating the
-- principal and resolving tenant membership. Missing context denies access.
DROP POLICY IF EXISTS fortress_cycle_tenant_isolation ON fortress_cycle_journal;
CREATE POLICY fortress_cycle_tenant_isolation ON fortress_cycle_journal
  FOR ALL
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Fail closed if the runtime role has not been provisioned or can bypass RLS.
-- The deployment/migration controller must create this role as a non-owner,
-- non-superuser role with NOBYPASSRLS before applying this migration.
DO $$
DECLARE
  runtime_role record;
  table_owner oid;
BEGIN
  SELECT oid, rolname, rolsuper, rolbypassrls
    INTO runtime_role
    FROM pg_roles
   WHERE rolname = 'fortress_runtime';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Required role fortress_runtime is not provisioned';
  END IF;
  IF runtime_role.rolsuper OR runtime_role.rolbypassrls THEN
    RAISE EXCEPTION 'fortress_runtime must not be superuser or bypass RLS';
  END IF;
  SELECT relowner INTO table_owner FROM pg_class WHERE oid = 'fortress_cycle_journal'::regclass;
  IF runtime_role.oid = table_owner THEN
    RAISE EXCEPTION 'fortress_runtime must not own fortress_cycle_journal';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member = runtime_role.oid OR roleid = runtime_role.oid) THEN
    RAISE EXCEPTION 'fortress_runtime must not inherit or assume privileges through role membership';
  END IF;
END
$$;

-- Reset any pre-existing grants on this dedicated role before applying
-- the explicit least-privilege table grants below.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM fortress_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM fortress_runtime;
REVOKE ALL ON SCHEMA public FROM fortress_runtime;
GRANT USAGE ON SCHEMA public TO fortress_runtime;

-- Runtime can append and read only. It must not own this table.
REVOKE ALL ON fortress_cycle_journal FROM fortress_runtime;
REVOKE ALL ON fortress_cycle_journal FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON fortress_cycle_journal FROM fortress_runtime;
GRANT SELECT, INSERT ON fortress_cycle_journal TO fortress_runtime;

-- Session revocation is checked on every authenticated request. The identity
-- service owns writes; the FORTRESS runtime receives read-only access.
CREATE TABLE IF NOT EXISTS fortress_session_revocations (
  tenant_id text NOT NULL,
  jti text NOT NULL,
  revoked_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL DEFAULT 'revoked',
  PRIMARY KEY (tenant_id, jti)
);
ALTER TABLE fortress_session_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_session_revocations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fortress_session_revocation_tenant_isolation ON fortress_session_revocations;
CREATE POLICY fortress_session_revocation_tenant_isolation ON fortress_session_revocations
  FOR ALL
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
REVOKE ALL ON fortress_session_revocations FROM PUBLIC;
REVOKE ALL ON fortress_session_revocations FROM fortress_runtime;
GRANT SELECT ON fortress_session_revocations TO fortress_runtime;

-- One-time hardening approvals are consumed transactionally. The trusted
-- identity/change-control issuer signs the approval; the runtime stores only
-- the approval identifier and its binding, never the bearer token.
CREATE TABLE IF NOT EXISTS fortress_change_approval_consumptions (
  tenant_id text NOT NULL,
  approval_id text NOT NULL,
  approver_id text NOT NULL,
  requester_id text NOT NULL,
  layer_id text NOT NULL,
  evidence_reference text NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, approval_id),
  CHECK (approver_id <> requester_id)
);
ALTER TABLE fortress_change_approval_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_change_approval_consumptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fortress_change_approval_tenant_isolation ON fortress_change_approval_consumptions;
CREATE POLICY fortress_change_approval_tenant_isolation ON fortress_change_approval_consumptions
  FOR ALL
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
REVOKE ALL ON fortress_change_approval_consumptions FROM PUBLIC;
REVOKE ALL ON fortress_change_approval_consumptions FROM fortress_runtime;
GRANT SELECT, INSERT ON fortress_change_approval_consumptions TO fortress_runtime;

-- GUARDIAN event IDs are consumed once per tenant. Only verified signed events
-- can enter this table through the FORTRESS runtime bridge.
CREATE TABLE IF NOT EXISTS fortress_guardian_event_consumptions (
  tenant_id text NOT NULL,
  event_id text NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, event_id)
);
ALTER TABLE fortress_guardian_event_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_guardian_event_consumptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fortress_guardian_event_tenant_isolation ON fortress_guardian_event_consumptions;
CREATE POLICY fortress_guardian_event_tenant_isolation ON fortress_guardian_event_consumptions
  FOR ALL
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
REVOKE ALL ON fortress_guardian_event_consumptions FROM PUBLIC;
REVOKE ALL ON fortress_guardian_event_consumptions FROM fortress_runtime;
GRANT SELECT, INSERT ON fortress_guardian_event_consumptions TO fortress_runtime;
