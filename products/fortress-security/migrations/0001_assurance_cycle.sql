-- FORTRESS continuous assurance snapshots and event history.
-- Apply using the IZAKHONO database migration authority; do not run from application startup.
CREATE TABLE IF NOT EXISTS fortress_assurance_cycles (
  tenant_id TEXT NOT NULL,
  cycle_id TEXT NOT NULL,
  cycle_number BIGINT NOT NULL CHECK (cycle_number > 0),
  started_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, cycle_id),
  UNIQUE (tenant_id, cycle_number),
  UNIQUE (tenant_id, cycle_id, cycle_number)
);
CREATE TABLE IF NOT EXISTS fortress_assurance_snapshots (
  tenant_id TEXT NOT NULL,
  cycle_id TEXT NOT NULL,
  cycle_number BIGINT NOT NULL CHECK (cycle_number > 0),
  snapshot_number BIGINT NOT NULL CHECK (snapshot_number > 0),
  previous_digest CHAR(64),
  snapshot_digest CHAR(64) NOT NULL,
  state_json JSONB NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, cycle_id, snapshot_number),
  CHECK ((snapshot_number = 1 AND previous_digest IS NULL) OR (snapshot_number > 1 AND previous_digest IS NOT NULL)),
  FOREIGN KEY (tenant_id, cycle_id, cycle_number) REFERENCES fortress_assurance_cycles (tenant_id, cycle_id, cycle_number)
);
CREATE INDEX IF NOT EXISTS fortress_assurance_latest_idx
  ON fortress_assurance_snapshots (tenant_id, cycle_id, snapshot_number DESC);

CREATE TABLE IF NOT EXISTS fortress_assurance_events (
  tenant_id TEXT NOT NULL,
  cycle_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  layer_id SMALLINT CHECK (layer_id BETWEEN 1 AND 12),
  occurred_at TIMESTAMPTZ NOT NULL,
  detail TEXT NOT NULL,
  PRIMARY KEY (tenant_id, cycle_id, event_id),
  FOREIGN KEY (tenant_id, cycle_id) REFERENCES fortress_assurance_cycles (tenant_id, cycle_id)
);
CREATE INDEX IF NOT EXISTS fortress_assurance_events_time_idx
  ON fortress_assurance_events (tenant_id, cycle_id, occurred_at);

CREATE TABLE IF NOT EXISTS fortress_assurance_audit_events (
  tenant_id TEXT NOT NULL,
  event_id CHAR(24) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  principal_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ALLOWED','DENIED')),
  reason TEXT,
  evidence_digest CHAR(64),
  PRIMARY KEY (tenant_id, event_id),
  CHECK (evidence_digest IS NULL OR evidence_digest ~ '^[a-f0-9]{64}

ALTER TABLE fortress_assurance_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_cycles FORCE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_events FORCE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_audit_events FORCE ROW LEVEL SECURITY;

DO $policy$
BEGIN
  CREATE POLICY fortress_assurance_cycles_tenant ON fortress_assurance_cycles
    USING (tenant_id = current_setting('izakhono.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('izakhono.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL;
END $policy$;
DO $policy$
BEGIN
  CREATE POLICY fortress_assurance_snapshots_tenant ON fortress_assurance_snapshots
    USING (tenant_id = current_setting('izakhono.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('izakhono.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL;
END $policy$;
DO $policy$
BEGIN
  CREATE POLICY fortress_assurance_events_tenant ON fortress_assurance_events
    USING (tenant_id = current_setting('izakhono.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('izakhono.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL;
END $policy$;

DO $policy$
BEGIN
  CREATE POLICY fortress_assurance_audit_tenant ON fortress_assurance_audit_events
    USING (tenant_id = current_setting('izakhono.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('izakhono.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL;
END $policy$;

CREATE OR REPLACE FUNCTION fortress_reject_assurance_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FORTRESS assurance history is append-only';
END;
$$;
DROP TRIGGER IF EXISTS fortress_assurance_snapshots_immutable ON fortress_assurance_snapshots;
CREATE TRIGGER fortress_assurance_snapshots_immutable
  BEFORE UPDATE OR DELETE ON fortress_assurance_snapshots
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_events_immutable ON fortress_assurance_events;
CREATE TRIGGER fortress_assurance_events_immutable
  BEFORE UPDATE OR DELETE ON fortress_assurance_events
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_assurance_mutation();

DROP TRIGGER IF EXISTS fortress_assurance_cycles_immutable ON fortress_assurance_cycles;
CREATE TRIGGER fortress_assurance_cycles_immutable
  BEFORE UPDATE OR DELETE ON fortress_assurance_cycles
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_cycles_no_truncate ON fortress_assurance_cycles;
CREATE TRIGGER fortress_assurance_cycles_no_truncate
  BEFORE TRUNCATE ON fortress_assurance_cycles
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_snapshots_no_truncate ON fortress_assurance_snapshots;
CREATE TRIGGER fortress_assurance_snapshots_no_truncate
  BEFORE TRUNCATE ON fortress_assurance_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_audit_immutable ON fortress_assurance_audit_events;
CREATE TRIGGER fortress_assurance_audit_immutable
  BEFORE UPDATE OR DELETE ON fortress_assurance_audit_events
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_audit_no_truncate ON fortress_assurance_audit_events;
CREATE TRIGGER fortress_assurance_audit_no_truncate
  BEFORE TRUNCATE ON fortress_assurance_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_events_no_truncate ON fortress_assurance_events;
CREATE TRIGGER fortress_assurance_events_no_truncate
  BEFORE TRUNCATE ON fortress_assurance_events
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_reject_assurance_mutation();

)
);
CREATE INDEX IF NOT EXISTS fortress_assurance_audit_time_idx
  ON fortress_assurance_audit_events (tenant_id, occurred_at DESC);


ALTER TABLE fortress_assurance_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_cycles FORCE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_assurance_events FORCE ROW LEVEL SECURITY;

DO $policy$
BEGIN
  CREATE POLICY fortress_assurance_cycles_tenant ON fortress_assurance_cycles
    USING (tenant_id = current_setting('izakhono.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('izakhono.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL;
END $policy$;
DO $policy$
BEGIN
  CREATE POLICY fortress_assurance_snapshots_tenant ON fortress_assurance_snapshots
    USING (tenant_id = current_setting('izakhono.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('izakhono.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL;
END $policy$;
DO $policy$
BEGIN
  CREATE POLICY fortress_assurance_events_tenant ON fortress_assurance_events
    USING (tenant_id = current_setting('izakhono.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('izakhono.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL;
END $policy$;

CREATE OR REPLACE FUNCTION fortress_reject_assurance_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FORTRESS assurance history is append-only';
END;
$$;
DROP TRIGGER IF EXISTS fortress_assurance_snapshots_immutable ON fortress_assurance_snapshots;
CREATE TRIGGER fortress_assurance_snapshots_immutable
  BEFORE UPDATE OR DELETE ON fortress_assurance_snapshots
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_events_immutable ON fortress_assurance_events;
CREATE TRIGGER fortress_assurance_events_immutable
  BEFORE UPDATE OR DELETE ON fortress_assurance_events
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_assurance_mutation();

DROP TRIGGER IF EXISTS fortress_assurance_cycles_immutable ON fortress_assurance_cycles;
CREATE TRIGGER fortress_assurance_cycles_immutable
  BEFORE UPDATE OR DELETE ON fortress_assurance_cycles
  FOR EACH ROW EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_cycles_no_truncate ON fortress_assurance_cycles;
CREATE TRIGGER fortress_assurance_cycles_no_truncate
  BEFORE TRUNCATE ON fortress_assurance_cycles
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_snapshots_no_truncate ON fortress_assurance_snapshots;
CREATE TRIGGER fortress_assurance_snapshots_no_truncate
  BEFORE TRUNCATE ON fortress_assurance_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_reject_assurance_mutation();
DROP TRIGGER IF EXISTS fortress_assurance_events_no_truncate ON fortress_assurance_events;
CREATE TRIGGER fortress_assurance_events_no_truncate
  BEFORE TRUNCATE ON fortress_assurance_events
  FOR EACH STATEMENT EXECUTE FUNCTION fortress_reject_assurance_mutation();

