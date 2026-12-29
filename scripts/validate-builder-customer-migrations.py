#!/usr/bin/env python3
"""Validate Builder customer-auth migration SQL and password-scheme reconciliation."""
from pathlib import Path
import sqlite3

root = Path(__file__).resolve().parents[1]
migration = root / "migrations" / "0034_builder_customer_auth_limits.sql"
db = sqlite3.connect(":memory:")
db.execute("""
CREATE TABLE builder_customers (
  id TEXT PRIMARY KEY,
  password_scheme TEXT NOT NULL DEFAULT 'scrypt-v1',
  password_hash TEXT NOT NULL
)
""")
db.execute(
    "INSERT INTO builder_customers(id,password_scheme,password_hash) VALUES(?,?,?)",
    ("existing-pbkdf2", "scrypt-v1", "pbkdf2-sha256$310000$aa$bb"),
)
db.execute(
    "INSERT INTO builder_customers(id,password_scheme,password_hash) VALUES(?,?,?)",
    ("existing-scrypt", "scrypt-v1", "scrypt$16384$aa$bb"),
)
db.executescript(migration.read_text(encoding="utf-8"))
assert db.execute(
    "SELECT password_scheme FROM builder_customers WHERE id='existing-pbkdf2'"
).fetchone()[0] == "pbkdf2-sha256"
assert db.execute(
    "SELECT password_scheme FROM builder_customers WHERE id='existing-scrypt'"
).fetchone()[0] == "scrypt-v1"
db.execute(
    "INSERT INTO builder_customers(id,password_hash) VALUES(?,?)",
    ("new-pbkdf2", "pbkdf2-sha256$310000$cc$dd"),
)
assert db.execute(
    "SELECT password_scheme FROM builder_customers WHERE id='new-pbkdf2'"
).fetchone()[0] == "pbkdf2-sha256"

upsert = """
INSERT INTO builder_customer_auth_limits(key_hash,window_started_at,attempts,updated_at)
VALUES(?,?,1,?)
ON CONFLICT(key_hash) DO UPDATE SET
 attempts=CASE WHEN builder_customer_auth_limits.window_started_at<=? THEN 1 ELSE builder_customer_auth_limits.attempts+1 END,
 window_started_at=CASE WHEN builder_customer_auth_limits.window_started_at<=? THEN excluded.window_started_at ELSE builder_customer_auth_limits.window_started_at END,
 updated_at=excluded.updated_at
RETURNING attempts
"""
args = ("hashed-key", "2026-12-29T00:00:00Z", "2026-12-29T00:00:00Z",
        "2026-12-28T23:45:00Z", "2026-12-28T23:45:00Z")
assert db.execute(upsert, args).fetchone()[0] == 1
assert db.execute(upsert, args).fetchone()[0] == 2
print("Builder customer-auth migration SQL: all checks passed.")
