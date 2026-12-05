BEGIN;
CREATE TABLE IF NOT EXISTS cloud_resource_reservations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES cloud_organizations(id),
  project_id TEXT NOT NULL REFERENCES cloud_projects(id),
  workload_id TEXT NOT NULL,
  host_id TEXT NOT NULL REFERENCES cloud_hosts(id),
  vcpu INTEGER NOT NULL CHECK (vcpu > 0),
  memory_mb BIGINT NOT NULL CHECK (memory_mb > 0),
  disk_gb BIGINT NOT NULL CHECK (disk_gb > 0),
  state TEXT NOT NULL CHECK (state IN ('held','committed','released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cloud_resource_active_workload_idx
  ON cloud_resource_reservations (organization_id, project_id, workload_id)
  WHERE state IN ('held','committed');
CREATE INDEX IF NOT EXISTS cloud_resource_host_state_idx
  ON cloud_resource_reservations (organization_id, host_id, state);
COMMIT;
