import pathlib
import sqlite3

migration_dir = pathlib.Path(__file__).resolve().parents[1] / "migrations"
connection = sqlite3.connect(":memory:")
connection.execute("PRAGMA foreign_keys = ON")

for migration in sorted(migration_dir.glob("*.sql")):
    connection.executescript(migration.read_text(encoding="utf-8"))

required = {
    "principals", "credentials", "refresh_sessions", "oauth_clients",
    "oauth_authorization_codes", "oauth_access_sessions", "oauth_principal_scopes",
    "oauth_scope_audit", "oauth_client_audit", "mfa_credentials",
    "mfa_challenges", "mfa_recovery_batches", "mfa_recovery_codes",
    "principal_invitations", "principal_lifecycle_audit",
}
tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
missing = required - tables
assert not missing, f"Missing migrated tables: {sorted(missing)}"

session_columns = {row[1] for row in connection.execute("PRAGMA table_info(refresh_sessions)")}
assert {"access_jti", "mfa_verified_at", "mfa_amr_json"} <= session_columns

# Validate foreign keys and core least-privilege constraints against the assembled schema.
assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
connection.execute(
    "INSERT INTO principals(id,tenant_id,email,display_name,role,active,created_at,updated_at) "
    "VALUES('owner','tenant','owner@example.test','Owner','OWNER',1,1,1)"
)
try:
    connection.execute(
        "INSERT INTO principals(id,tenant_id,email,display_name,role,active,created_at,updated_at) "
        "VALUES('owner2','tenant','owner2@example.test','Second Owner','OWNER',1,1,1)"
    )
    raise AssertionError("The unique OWNER invariant was not enforced")
except sqlite3.IntegrityError:
    pass

connection.close()
print("FORTRESS Identity SQL migrations and constraints: PASS")
