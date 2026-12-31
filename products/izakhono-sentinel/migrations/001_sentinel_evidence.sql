-- IZAKHONO SENTINEL durable evidence schema.
-- Apply through the owner-controlled IZAKHONO DATA migration process.
-- This file does not create credentials, roles, databases, or network access.

CREATE TABLE IF NOT EXISTS sentinel_event_journal (
    tenant_id text NOT NULL,
    event_hash char(64) NOT NULL,
    previous_hash text NOT NULL,
    event_type text NOT NULL,
    recorded_at timestamptz NOT NULL,
    event_data jsonb NOT NULL,
    PRIMARY KEY (tenant_id, event_hash)
);

CREATE INDEX IF NOT EXISTS sentinel_event_journal_time_idx
    ON sentinel_event_journal (tenant_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS sentinel_event_journal_type_idx
    ON sentinel_event_journal (tenant_id, event_type, recorded_at DESC);

CREATE TABLE IF NOT EXISTS sentinel_node_state (
    tenant_id text NOT NULL,
    node_id text NOT NULL CHECK (node_id IN ('NODE01', 'NODE02', 'NODE03', 'NODE04')),
    observed_at timestamptz NOT NULL,
    node_data jsonb NOT NULL,
    PRIMARY KEY (tenant_id, node_id)
);
