"""Live PostgreSQL integration checks for the FORTRESS recovery ledger.

Runs only against a disposable CI database supplied through FORTRESS_TEST_DSN.
It applies the real migration and exercises PostgreSQL RLS, privileges,
append-only triggers, exact approval binding and atomic single-use consumption.
"""
from __future__ import annotations

import os
from pathlib import Path

import psycopg
from psycopg import errors

ROOT = Path(__file__).resolve().parents[3]
MIGRATION = ROOT / "products/fortress-security/migrations/0001_recovery_audit.sql"


def main() -> None:
    dsn = os.environ["FORTRESS_TEST_DSN"]
    migration = MIGRATION.read_text(encoding="utf-8")

    # The migration runs as the disposable database owner, just as a controlled
    # migration job would. The application role is deliberately non-owner.
    with psycopg.connect(dsn) as owner:
        owner.execute(migration, prepare=False)
        owner.execute("CREATE ROLE fortress_app NOLOGIN")
        owner.execute("GRANT USAGE ON SCHEMA public TO fortress_app")
        owner.execute(
            "GRANT SELECT, INSERT ON fortress_recovery_audit_events, "
            "fortress_recovery_approval_consumptions TO fortress_app"
        )
        owner.commit()

    with psycopg.connect(dsn) as app:
        app.execute("SET ROLE fortress_app")
        app.execute("SELECT set_config('app.fortress_tenant_id', %s, true)", ("tenant-a",))
        app.execute(
            """INSERT INTO fortress_recovery_audit_events
               (id, occurred_at, principal_id, tenant_id, action, resource, outcome,
                request_id, requester_id)
               VALUES (%s, now(), %s, %s, 'recovery:request', %s, 'ALLOWED', %s, %s)""",
            ("111111111111111111111111", "requester-a", "tenant-a",
             "backup:prod", "request-1", "requester-a"),
        )
        # Database-side guard: an application writer cannot forge an approval
        # when the matching request has not been durably recorded.
        try:
            with app.transaction():
                app.execute(
                    """INSERT INTO fortress_recovery_audit_events
                       (id, occurred_at, principal_id, tenant_id, action, resource, outcome,
                        request_id, requester_id, approver_id)
                       VALUES (%s, now(), %s, %s, 'recovery:approve', %s, 'ALLOWED', %s, %s, %s)""",
                    ("666666666666666666666666", "approver-a", "tenant-a",
                     "backup:prod", "missing-request", "requester-a", "approver-a"),
                )
        except errors.RaiseException as exc:
            assert "persisted recovery request" in str(exc)
        else:
            raise AssertionError("database must reject approval without a matching request")

        app.execute(
            """INSERT INTO fortress_recovery_audit_events
               (id, occurred_at, principal_id, tenant_id, action, resource, outcome,
                request_id, requester_id, approver_id)
               VALUES (%s, now(), %s, %s, 'recovery:approve', %s, 'ALLOWED', %s, %s, %s)""",
            ("222222222222222222222222", "approver-a", "tenant-a",
             "backup:prod", "request-1", "requester-a", "approver-a"),
        )

        consume_sql = """INSERT INTO fortress_recovery_approval_consumptions
            (approval_event_id, tenant_id, request_id, resource, requester_id, approver_id)
            SELECT id, tenant_id, request_id, resource, requester_id, approver_id
            FROM fortress_recovery_audit_events
            WHERE tenant_id=%s AND request_id=%s AND resource=%s
              AND requester_id=%s AND approver_id=%s AND principal_id=%s
              AND action='recovery:approve' AND outcome='ALLOWED'
            ORDER BY occurred_at DESC LIMIT 1
            ON CONFLICT (tenant_id, request_id, resource, requester_id) DO NOTHING
            RETURNING approval_event_id"""
        first = app.execute(
            consume_sql,
            ("tenant-a", "request-1", "backup:prod", "requester-a", "approver-a", "approver-a"),
        )
        assert first.rowcount == 1, "matching approval must be consumable once"
        second = app.execute(
            consume_sql,
            ("tenant-a", "request-1", "backup:prod", "requester-a", "approver-a", "approver-a"),
        )
        assert second.rowcount == 0, "a recovery request must not be consumed twice"

        # A separate recovery request is raced by two independent PostgreSQL
        # sessions. The unique scope constraint must permit exactly one winner.
        app.execute(
            """INSERT INTO fortress_recovery_audit_events
               (id, occurred_at, principal_id, tenant_id, action, resource, outcome,
                request_id, requester_id)
               VALUES (%s, now(), %s, %s, 'recovery:request', %s, 'ALLOWED', %s, %s)""",
            ("444444444444444444444444", "requester-a", "tenant-a",
             "backup:prod", "request-2", "requester-a"),
        )
        app.execute(
            """INSERT INTO fortress_recovery_audit_events
               (id, occurred_at, principal_id, tenant_id, action, resource, outcome,
                request_id, requester_id, approver_id)
               VALUES (%s, now(), %s, %s, 'recovery:approve', %s, 'ALLOWED', %s, %s, %s)""",
            ("555555555555555555555555", "approver-a", "tenant-a",
             "backup:prod", "request-2", "requester-a", "approver-a"),
        )
        # Make the request and approval visible to both racing sessions.
        app.commit()

        def concurrent_consume() -> int:
            with psycopg.connect(dsn) as connection:
                connection.execute("SET ROLE fortress_app")
                connection.execute(
                    "SELECT set_config('app.fortress_tenant_id', %s, true)",
                    ("tenant-a",),
                )
                result = connection.execute(
                    consume_sql,
                    ("tenant-a", "request-2", "backup:prod",
                     "requester-a", "approver-a", "approver-a"),
                )
                return result.rowcount

        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=2) as executor:
            raced = list(executor.map(lambda _: concurrent_consume(), range(2)))
        assert sorted(raced) == [0, 1], (
            "concurrent execution attempts must produce exactly one winner"
        )

        # SET LOCAL tenant context is transaction-scoped. The commit above
        # deliberately ended that context, so re-establish it for this read.
        app.execute(
            "SELECT set_config('app.fortress_tenant_id', %s, true)",
            ("tenant-a",),
        )
        visible = app.execute(
            "SELECT count(*) FROM fortress_recovery_audit_events"
        ).fetchone()[0]
        assert visible == 4, "tenant-a must see both matching request/approval pairs"

        app.execute("SELECT set_config('app.fortress_tenant_id', %s, true)", ("tenant-b",))
        hidden = app.execute(
            "SELECT count(*) FROM fortress_recovery_audit_events"
        ).fetchone()[0]
        assert hidden == 0, "tenant-b must not see tenant-a audit events"

        try:
            with app.transaction():
                app.execute(
                    """INSERT INTO fortress_recovery_audit_events
                       (id, occurred_at, principal_id, tenant_id, action, resource, outcome)
                       VALUES (%s, now(), %s, %s, 'recovery:read', %s, 'ALLOWED')""",
                    ("333333333333333333333333", "intruder", "tenant-a", "backup:prod"),
                )
        except errors.InsufficientPrivilege:
            pass
        else:
            raise AssertionError("RLS must reject cross-tenant writes")

        privileges = app.execute(
            """SELECT has_table_privilege('fortress_app',
                       'fortress_recovery_audit_events', 'UPDATE'),
                      has_table_privilege('fortress_app',
                       'fortress_recovery_audit_events', 'DELETE'),
                      has_table_privilege('fortress_app',
                       'fortress_recovery_audit_events', 'TRUNCATE'),
                      (SELECT rolbypassrls FROM pg_roles WHERE rolname='fortress_app')"""
        ).fetchone()
        assert privileges == (False, False, False, False), (
            "application role must be least-privilege and must not bypass RLS"
        )

    # Verify the append-only trigger itself, not merely the application's
    # missing UPDATE grant. The owner still encounters the trigger.
    with psycopg.connect(dsn) as owner:
        owner.execute("SELECT set_config('app.fortress_tenant_id', %s, true)", ("tenant-a",))
        try:
            with owner.transaction():
                owner.execute(
                    "UPDATE fortress_recovery_audit_events SET reason='tamper' WHERE id=%s",
                    ("111111111111111111111111",),
                )
        except errors.RaiseException as exc:
            assert "append-only" in str(exc)
        else:
            raise AssertionError("append-only trigger must reject audit mutation")

        # Even the table owner cannot bypass append-only with TRUNCATE.
        for table in (
            "fortress_recovery_audit_events",
            "fortress_recovery_approval_consumptions",
        ):
            try:
                with owner.transaction():
                    owner.execute(f"TRUNCATE TABLE {table} CASCADE")
            except errors.RaiseException as exc:
                assert "append-only" in str(exc)
            else:
                raise AssertionError(f"append-only trigger must reject TRUNCATE on {table}")

    print("FORTRESS_POSTGRES_INTEGRATION: PASS")


if __name__ == "__main__":
    main()
