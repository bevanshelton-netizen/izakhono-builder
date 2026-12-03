CREATE TABLE IF NOT EXISTS host_files (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES host_customers(id) ON DELETE RESTRICT,
  object_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT,
  status TEXT NOT NULL DEFAULT 'pending_upload'
    CHECK (status IN ('pending_upload','active','quarantined','deleting','deleted','failed')),
  created_by TEXT NOT NULL DEFAULT 'system',
  upload_token_hash TEXT,
  upload_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS host_files_customer_created_idx ON host_files(customer_id, created_at DESC);
CREATE TABLE IF NOT EXISTS host_file_links (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES host_files(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES host_customers(id) ON DELETE RESTRICT,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  max_downloads INTEGER NOT NULL CHECK (max_downloads BETWEEN 1 AND 100),
  download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_downloaded_at TIMESTAMPTZ,
  CHECK (download_count <= max_downloads)
);
CREATE INDEX IF NOT EXISTS host_file_links_file_idx ON host_file_links(file_id);
CREATE INDEX IF NOT EXISTS host_file_links_expiry_idx ON host_file_links(expires_at);
CREATE TABLE IF NOT EXISTS host_file_audit_events (
  id TEXT PRIMARY KEY,
  customer_id TEXT REFERENCES host_customers(id) ON DELETE RESTRICT,
  file_id TEXT REFERENCES host_files(id) ON DELETE RESTRICT,
  link_id TEXT REFERENCES host_file_links(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  request_id TEXT NOT NULL,
  detail_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS host_file_audit_file_created_idx ON host_file_audit_events(file_id, created_at DESC);
