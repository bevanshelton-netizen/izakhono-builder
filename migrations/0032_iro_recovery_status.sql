CREATE TABLE IF NOT EXISTS iro_recovery_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  report_json TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ready', 'degraded', 'unconfigured'))
);
