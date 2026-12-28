-- FORTRESS recursive onion-cycle evidence journal.
-- Apply through the IZAKHONO PostgreSQL migration controller, not ad hoc.
CREATE TABLE IF NOT EXISTS fortress_cycle_journal (
  tenant_id text NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  cycle_number integer NOT NULL CHECK (cycle_number > 0),
  event_type text NOT NULL CHECK (event_type IN ('CYCLE_CREATED','PHASE_RECORDED','LAYER_REOPENED','CYCLE_COMPLETED')),
  occurred_at timestamptz NOT NULL,
  state_json jsonb NOT NULL,
  previous_hash char(64) NOT NULL,
  entry_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sequence),
  UNIQUE (tenant_id, entry_hash)
);
CREATE INDEX IF NOT EXISTS fortress_cycle_journal_cycle_idx
  ON fortress_cycle_journal (tenant_id, cycle_number, sequence);
ALTER TABLE fortress_cycle_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortress_cycle_journal FORCE ROW LEVEL SECURITY;
-- Runtime role must set app.tenant_id for every transaction. No permissive policy
-- is created here: deployment must provision a narrowly scoped tenant policy.
REVOKE UPDATE, DELETE, TRUNCATE ON fortress_cycle_journal FROM PUBLIC;
GRANT SELECT, INSERT ON fortress_cycle_journal TO fortress_runtime;
