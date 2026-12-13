from pathlib import Path
import os
import psycopg

DSN = os.environ["DATABASE_URL"]
MIGRATION = Path(__file__).resolve().parents[1] / "migrations" / "20261213183254_iz_one_service_runtime_read_rpc.sql"

def main():
    connection = psycopg.connect(DSN)
    try:
        with connection.cursor() as cur:
            for role in ("anon", "authenticated", "service_role"):
                cur.execute(f"CREATE ROLE {role} NOLOGIN")
            cur.execute("CREATE SCHEMA one")
            cur.execute("""
                CREATE TABLE one.service_runtime_state (
                    service_slug text PRIMARY KEY,
                    state text NOT NULL,
                    health text NOT NULL,
                    version text NOT NULL,
                    last_check_at timestamptz,
                    last_event_at timestamptz,
                    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
                    updated_at timestamptz NOT NULL DEFAULT now()
                )
            """)
            cur.execute("GRANT USAGE ON SCHEMA one TO service_role")
            cur.execute("GRANT SELECT ON one.service_runtime_state TO service_role")
            cur.execute("""
                INSERT INTO one.service_runtime_state
                    (service_slug,state,health,version,metadata)
                VALUES
                    ('nav','foundation','unknown','v1','{"private":"must_not_escape"}'),
                    ('search','foundation','unknown','v1','{"private":"must_not_escape"}')
            """)
            cur.execute(MIGRATION.read_text(encoding="utf-8"))
        connection.commit()

        with connection.cursor() as cur:
            cur.execute("BEGIN")
            cur.execute("SET LOCAL ROLE service_role")
            cur.execute("SELECT * FROM public.iz_one_service_runtime_read()")
            rows = cur.fetchall()
            assert len(rows) == 2, rows
            assert [row[0] for row in rows] == ["nav", "search"], rows
            assert all(len(row) == 5 for row in rows), rows
            cur.execute("ROLLBACK")

        for role in ("anon", "authenticated"):
            with connection.cursor() as cur:
                cur.execute("BEGIN")
                cur.execute(f"SET LOCAL ROLE {role}")
                try:
                    cur.execute("SELECT * FROM public.iz_one_service_runtime_read()")
                except psycopg.errors.InsufficientPrivilege:
                    cur.execute("ROLLBACK")
                else:
                    cur.execute("ROLLBACK")
                    raise AssertionError(f"{role} unexpectedly executed the runtime RPC")

        with connection.cursor() as cur:
            cur.execute("""
                SELECT p.prosecdef, p.provolatile, p.proconfig,
                       has_function_privilege('service_role',p.oid,'EXECUTE'),
                       has_function_privilege('anon',p.oid,'EXECUTE'),
                       has_function_privilege('authenticated',p.oid,'EXECUTE')
                FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname='public' AND p.proname='iz_one_service_runtime_read'
            """)
            row = cur.fetchone()
            assert row is not None
            assert row[0] is False, row
            assert row[1] == "s", row
            assert 'search_path=""' in (row[2] or []), row
            assert row[3] is True and row[4] is False and row[5] is False, row

        print("IZAKHONO_ONE_RUNTIME_RPC_SECURITY: PASS")
    finally:
        connection.close()

if __name__ == "__main__":
    main()
