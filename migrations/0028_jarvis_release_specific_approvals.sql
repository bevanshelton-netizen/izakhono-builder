-- Release-specific J.A.R.V.I.S. owner approval records.
-- This migration is source only until the configured IZAKHONO D1 target is independently verified.
CREATE TABLE IF NOT EXISTS jarvis_release_approvals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  platform_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  release_digest TEXT NOT NULL CHECK(length(release_digest)=71 AND substr(release_digest,1,7)='sha256:'),
  execution_host_id TEXT NOT NULL,
  host_evidence_ref TEXT NOT NULL,
  host_evidence_digest TEXT NOT NULL CHECK(length(host_evidence_digest)=64),
  edge_evidence_ref TEXT NOT NULL,
  edge_evidence_digest TEXT NOT NULL CHECK(length(edge_evidence_digest)=64),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','rejected','revoked','expired')),
  proposed_by TEXT NOT NULL,
  approver_id TEXT,
  decision_id TEXT UNIQUE,
  reason TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jarvis_release_approval_scope
  ON jarvis_release_approvals(tenant_id,platform_id,release_id,release_digest,status,expires_at);
CREATE INDEX IF NOT EXISTS idx_jarvis_release_approval_evidence
  ON jarvis_release_approvals(tenant_id,platform_id,host_evidence_ref,edge_evidence_ref);

CREATE TABLE IF NOT EXISTS jarvis_release_approval_decisions (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL UNIQUE REFERENCES jarvis_release_approvals(id),
  tenant_id TEXT NOT NULL,
  platform_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
  approver_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  decided_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS jarvis_release_decisions_no_update
BEFORE UPDATE ON jarvis_release_approval_decisions
BEGIN SELECT RAISE(ABORT, 'release approval decisions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS jarvis_release_decisions_no_delete
BEFORE DELETE ON jarvis_release_approval_decisions
BEGIN SELECT RAISE(ABORT, 'release approval decisions are immutable'); END;

CREATE TABLE IF NOT EXISTS jarvis_release_approval_events (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  platform_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jarvis_release_approval_events_scope
  ON jarvis_release_approval_events(tenant_id,platform_id,approval_id,occurred_at);
CREATE TRIGGER IF NOT EXISTS jarvis_release_approval_events_no_update
BEFORE UPDATE ON jarvis_release_approval_events
BEGIN SELECT RAISE(ABORT, 'release approval events are immutable'); END;
CREATE TRIGGER IF NOT EXISTS jarvis_release_approval_events_no_delete
BEFORE DELETE ON jarvis_release_approval_events
BEGIN SELECT RAISE(ABORT, 'release approval events are immutable'); END;
