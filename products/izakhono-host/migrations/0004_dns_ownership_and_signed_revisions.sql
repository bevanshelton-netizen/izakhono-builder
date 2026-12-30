-- HOST DNS Authority v1: domain ownership challenges, immutable signed revisions and activation evidence.
ALTER TABLE dns_zones ADD COLUMN ownership_verified_at TEXT;
ALTER TABLE dns_zones ADD COLUMN last_published_at TEXT;

CREATE TABLE IF NOT EXISTS dns_ownership_challenges (
  id TEXT PRIMARY KEY,
  zone_id TEXT NOT NULL REFERENCES dns_zones(id) ON DELETE CASCADE,
  record_name TEXT NOT NULL,
  record_value TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','expired','failed')),
  expires_at TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_dns_ownership_zone_status
  ON dns_ownership_challenges(zone_id,status,created_at);

CREATE TABLE IF NOT EXISTS dns_zone_revisions (
  id TEXT PRIMARY KEY,
  zone_id TEXT NOT NULL REFERENCES dns_zones(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  serial INTEGER NOT NULL CHECK (serial BETWEEN 1 AND 4294967295),
  zone_bundle_json TEXT NOT NULL,
  digest_sha256 TEXT NOT NULL CHECK (length(digest_sha256)=64),
  signature TEXT NOT NULL,
  signing_key_id TEXT NOT NULL,
  ownership_challenge_id TEXT NOT NULL REFERENCES dns_ownership_challenges(id),
  status TEXT NOT NULL DEFAULT 'signed' CHECK (status IN ('signed','submitted','activated','failed','rolled_back')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(zone_id,revision),
  UNIQUE(zone_id,serial)
);
CREATE INDEX IF NOT EXISTS idx_dns_zone_revisions_latest
  ON dns_zone_revisions(zone_id,revision DESC);

CREATE TABLE IF NOT EXISTS dns_activation_events (
  id TEXT PRIMARY KEY,
  zone_id TEXT NOT NULL REFERENCES dns_zones(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('activated','rejected','failed','rolled_back')),
  evidence_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (zone_id,revision) REFERENCES dns_zone_revisions(zone_id,revision)
);
CREATE INDEX IF NOT EXISTS idx_dns_activation_events_zone
  ON dns_activation_events(zone_id,created_at DESC);
