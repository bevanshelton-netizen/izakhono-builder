-- FORTRESS continuous assurance snapshots and event history.
-- Apply using the IZAKHONO database migration authority; do not run from application startup.
CREATE TABLE IF NOT EXISTS fortress_assurance_cycles (
  tenant_id TEXT NOT NULL,
  cycle_id TEXT NOT NULL,
  cycle_number BIGINT NOT NULL CHECK (cycle_number > 0),
  started_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, cycle_id),
  UNIQUE (tenant_id, cycle_number)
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
  FOREIGN KEY (tenant_id, cycle_id) REFERENCES fortress_assurance_cycles (tenant_id, cycle_id)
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
