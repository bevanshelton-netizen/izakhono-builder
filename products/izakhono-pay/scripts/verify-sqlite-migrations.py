#!/usr/bin/env python3
"""Execute the SQLite-compatible IZAKHONO PAY migrations in an isolated database.

Migration 0020 is a PostgreSQL/Supabase acceptance function and is deliberately
excluded from this SQLite/Cloudflare D1 schema-chain check.
"""
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = [
    "0001_core.sql",
    "0001_pay_v1.sql",
    "0002_merchants_fortress.sql",
    "0003_merchant_auth_idempotency.sql",
    "0004_idempotency_fingerprint.sql",
    "0005_merchant_webhooks.sql",
    "0006_merchant_return_origins.sql",
    "0007_reconciliation.sql",
    "0017_izakhono_pay_api_key_issuance.sql",
    "0018_izakhono_pay_live_readiness.sql",
    "0019_business_of_music_merchant_staged.sql",
    "0021_merchant_api_key_schema.sql",
    "0022_retire_legacy_provider_routes.sql",
]

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")

for name in MIGRATIONS:
    path = ROOT / "migrations" / name
    if not path.is_file():
        raise SystemExit(f"Missing required migration: {path}")
    db.executescript(path.read_text(encoding="utf-8"))

tables = {
    row[0]
    for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
}
required_tables = {
    "pay_merchants",
    "pay_api_keys",
    "pay_auth_events",
    "pay_live_readiness_checks",
    "pay_live_provider_credentials",
}
missing = required_tables - tables
if missing:
    raise SystemExit(f"Migration chain missing tables: {sorted(missing)}")

legacy_routes = list(db.execute(
    "SELECT provider, enabled FROM routing_rules WHERE provider IN ('paystack', 'payfast') AND enabled != 0"
))
if legacy_routes:
    raise SystemExit(f"Retired providers remain enabled for routing: {legacy_routes}")

indexes = {
    row[0]
    for row in db.execute("SELECT name FROM sqlite_master WHERE type='index'")
}
required_indexes = {
    "idx_pay_api_keys_merchant_status",
    "idx_pay_api_keys_merchant_created",
    "idx_pay_auth_events_merchant_created",
    "idx_pay_auth_events_key_created",
}
if required_indexes - indexes:
    raise SystemExit(f"Missing API-key indexes: {sorted(required_indexes - indexes)}")

db.execute(
    "INSERT INTO pay_merchants(id,name,email,status,created_at) VALUES(?,?,?,?,?)",
    ("merchant_test", "Migration Test Merchant", "test@example.invalid", "staged", "2026-01-01T00:00:00Z"),
)
db.execute(
    """INSERT INTO pay_api_keys
       (id,merchant_id,key_prefix,key_hash,label,status,created_at)
       VALUES(?,?,?,?,?,?,?)""",
    ("key_test", "merchant_test", "ip_test", "sha256:test-only-hash", "CI test", "active", "2026-01-01T00:00:00Z"),
)
db.execute(
    """INSERT INTO pay_auth_events
       (id,merchant_id,key_id,event_type,created_at)
       VALUES(?,?,?,?,?)""",
    ("auth_test", "merchant_test", "key_test", "issued", "2026-01-01T00:00:00Z"),
)

stored = db.execute(
    "SELECT key_hash FROM pay_api_keys WHERE id='key_test'"
).fetchone()[0]
if stored != "sha256:test-only-hash":
    raise SystemExit("API-key hash persistence check failed")

db.execute("DELETE FROM pay_api_keys WHERE id='key_test'")
event_key = db.execute(
    "SELECT key_id FROM pay_auth_events WHERE id='auth_test'"
).fetchone()[0]
if event_key is not None:
    raise SystemExit("API-key deletion did not preserve audit event with a null key reference")

violations = list(db.execute("PRAGMA foreign_key_check"))
if violations:
    raise SystemExit(f"Foreign-key violations: {violations}")

print(
    f"IZAKHONO PAY SQLite migration chain passed: "
    f"{len(MIGRATIONS)} migrations, required tables/indexes, API-key audit FK behavior"
)
