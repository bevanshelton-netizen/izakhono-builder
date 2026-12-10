BEGIN;
CREATE TABLE IF NOT EXISTS cloud_hosts (
  id TEXT PRIMARY KEY,
  host_identity TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL REFERENCES cloud_organizations(id),
  region TEXT NOT NULL,
  zone TEXT NOT NULL,
  failure_domain TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending_verification','ready','draining','offline','quarantined')),
  verified_at TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ,
  capacity_vcpu INTEGER NOT NULL CHECK(capacity_vcpu >= 0),
  capacity_memory_mb BIGINT NOT NULL CHECK(capacity_memory_mb >= 0),
  capacity_disk_gb BIGINT NOT NULL CHECK(capacity_disk_gb >= 0),
  capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(status <> 'ready' OR verified_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS cloud_hosts_placement_idx ON cloud_hosts(organization_id,status,region,zone,last_heartbeat_at);
CREATE TABLE IF NOT EXISTS cloud_capacity_reservations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES cloud_organizations(id),
  host_id TEXT NOT NULL REFERENCES cloud_hosts(id),
  project_id TEXT NOT NULL REFERENCES cloud_projects(id),
  instance_id TEXT NOT NULL REFERENCES cloud_instances(id),
  vcpu INTEGER NOT NULL CHECK(vcpu > 0),
  memory_mb BIGINT NOT NULL CHECK(memory_mb > 0),
  disk_gb INTEGER NOT NULL CHECK(disk_gb > 0),
  status TEXT NOT NULL CHECK(status IN ('reserved','committed','released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at TIMESTAMPTZ,
  UNIQUE(instance_id)
);
CREATE INDEX IF NOT EXISTS cloud_capacity_host_idx ON cloud_capacity_reservations(host_id,status);
CREATE INDEX IF NOT EXISTS cloud_capacity_org_idx ON cloud_capacity_reservations(organization_id,project_id,status);
COMMIT;
