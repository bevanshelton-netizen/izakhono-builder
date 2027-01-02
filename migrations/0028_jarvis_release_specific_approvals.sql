-- Release-specific J.A.R.V.I.S. owner approval records.
-- This migration is source only until the configured IZAKHONO D1 target is independently verified.
CREATE TABLE IF NOT EXISTS jarvis_release_approvals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  platform_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  release_digest TEXT NOT NULL CHECK(length(release_digest)=71 AND substr(release_digest,1,7)='sha256:' AND substr(release_digest,8) NOT GLOB '*[^a-f0-9]*'),
  execution_host_id TEXT NOT NULL,
  host_evidence_ref TEXT NOT NULL,
  host_evidence_digest TEXT NOT NULL CHECK(length(host_evidence_digest)=64 AND host_evidence_digest NOT GLOB '*[^a-f0-9]*'),
  edge_evidence_ref TEXT NOT NULL,
  edge_evidence_digest TEXT NOT NULL CHECK(length(edge_evidence_digest)=64 AND edge_evidence_digest NOT GLOB '*[^a-f0-9]*'),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','rejected')),
  proposed_by TEXT NOT NULL,
  approver_id TEXT,
  decision_id TEXT UNIQUE,
  reason TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TEXT,
  CHECK(julianday(expires_at)>julianday(created_at) AND julianday(expires_at)<=julianday(created_at)+1)
);
CREATE TRIGGER IF NOT EXISTS jarvis_release_approvals_guard_insert
BEFORE INSERT ON jarvis_release_approvals
WHEN NEW.status <> 'proposed'
  OR NEW.approver_id IS NOT NULL
  OR NEW.decision_id IS NOT NULL
  OR NEW.reason IS NOT NULL
  OR NEW.decided_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'release approvals must begin as unapproved proposals'); END;

CREATE INDEX IF NOT EXISTS idx_jarvis_release_approval_scope
  ON jarvis_release_approvals(tenant_id,platform_id,release_id,release_digest,status,expires_at);
CREATE INDEX IF NOT EXISTS idx_jarvis_release_approval_evidence
  ON jarvis_release_approvals(tenant_id,platform_id,host_evidence_ref,edge_evidence_ref);

CREATE TRIGGER IF NOT EXISTS jarvis_release_approvals_no_delete
BEFORE DELETE ON jarvis_release_approvals
BEGIN SELECT RAISE(ABORT, 'release approval records are retained'); END;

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
CREATE TRIGGER IF NOT EXISTS jarvis_release_decisions_guard_insert
BEFORE INSERT ON jarvis_release_approval_decisions
WHEN NOT EXISTS (
  SELECT 1 FROM jarvis_release_approvals a
  WHERE a.id=NEW.approval_id
    AND a.tenant_id=NEW.tenant_id
    AND a.platform_id=NEW.platform_id
    AND a.status='proposed'
    AND a.expires_at>NEW.decided_at
)
BEGIN SELECT RAISE(ABORT, 'decision must target an unexpired proposed release approval'); END;

CREATE TRIGGER IF NOT EXISTS jarvis_release_approvals_guard_update
BEFORE UPDATE ON jarvis_release_approvals
WHEN OLD.status <> 'proposed'
  OR NEW.status NOT IN ('approved','rejected')
  OR NEW.id <> OLD.id
  OR NEW.tenant_id <> OLD.tenant_id
  OR NEW.platform_id <> OLD.platform_id
  OR NEW.release_id <> OLD.release_id
  OR NEW.release_digest <> OLD.release_digest
  OR NEW.execution_host_id <> OLD.execution_host_id
  OR NEW.host_evidence_ref <> OLD.host_evidence_ref
  OR NEW.host_evidence_digest <> OLD.host_evidence_digest
  OR NEW.edge_evidence_ref <> OLD.edge_evidence_ref
  OR NEW.edge_evidence_digest <> OLD.edge_evidence_digest
  OR NEW.proposed_by <> OLD.proposed_by
  OR NEW.expires_at <> OLD.expires_at
  OR NEW.created_at <> OLD.created_at
  OR NEW.approver_id IS NULL
  OR NEW.decision_id IS NULL
  OR NEW.reason IS NULL
  OR NEW.decided_at IS NULL
  OR NOT EXISTS (
    SELECT 1 FROM jarvis_release_approval_decisions d
    WHERE d.id=NEW.decision_id AND d.approval_id=NEW.id
      AND d.tenant_id=NEW.tenant_id AND d.platform_id=NEW.platform_id
      AND d.decision=NEW.status AND d.approver_id=NEW.approver_id
      AND d.reason=NEW.reason AND d.decided_at=NEW.decided_at
  )
BEGIN SELECT RAISE(ABORT, 'release approval binding is immutable and decisions are single-transition'); END;

CREATE TRIGGER IF NOT EXISTS jarvis_release_decisions_no_update
BEFORE UPDATE ON jarvis_release_approval_decisions
BEGIN SELECT RAISE(ABORT, 'release approval decisions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS jarvis_release_decisions_no_delete
BEFORE DELETE ON jarvis_release_approval_decisions
BEGIN SELECT RAISE(ABORT, 'release approval decisions are immutable'); END;

CREATE TABLE IF NOT EXISTS jarvis_release_approval_events (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES jarvis_release_approvals(id),
  tenant_id TEXT NOT NULL,
  platform_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('approval.proposed','approval.approved','approval.rejected')),
  actor_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(detail_json)),
  occurred_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS jarvis_release_approval_events_guard_insert
BEFORE INSERT ON jarvis_release_approval_events
WHEN NOT EXISTS (
  SELECT 1 FROM jarvis_release_approvals a
  WHERE a.id=NEW.approval_id AND a.tenant_id=NEW.tenant_id AND a.platform_id=NEW.platform_id
    AND (
      (NEW.event_type='approval.proposed' AND a.proposed_by=NEW.actor_id AND a.status='proposed')
      OR
      (NEW.event_type IN ('approval.approved','approval.rejected') AND EXISTS (
        SELECT 1 FROM jarvis_release_approval_decisions d
        WHERE d.id=json_extract(NEW.detail_json,'$.decision_id')
          AND d.approval_id=a.id AND d.tenant_id=a.tenant_id AND d.platform_id=a.platform_id
          AND d.decision=substr(NEW.event_type,10) AND d.approver_id=NEW.actor_id
      ))
    )
)
BEGIN SELECT RAISE(ABORT, 'release approval event must match its immutable proposal or decision'); END;

CREATE INDEX IF NOT EXISTS idx_jarvis_release_approval_events_scope
  ON jarvis_release_approval_events(tenant_id,platform_id,approval_id,occurred_at);
CREATE TRIGGER IF NOT EXISTS jarvis_release_approval_events_no_update
BEFORE UPDATE ON jarvis_release_approval_events
BEGIN SELECT RAISE(ABORT, 'release approval events are immutable'); END;
CREATE TRIGGER IF NOT EXISTS jarvis_release_approval_events_no_delete
BEFORE DELETE ON jarvis_release_approval_events
BEGIN SELECT RAISE(ABORT, 'release approval events are immutable'); END;
