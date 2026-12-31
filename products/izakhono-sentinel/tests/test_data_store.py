import unittest
import sys

from data_store import PostgresSentinelStore


class FakeCursor:
    def __init__(self, connection):
        self.connection = connection
    def execute(self, sql, params):
        self.connection.calls.append((sql, params))
    def close(self):
        pass


class FakeConnection:
    def __init__(self):
        self.calls = []
        self.commits = 0
        self.rollbacks = 0
    def cursor(self):
        return FakeCursor(self)
    def commit(self):
        self.commits += 1
    def rollback(self):
        self.rollbacks += 1


class DataStoreTests(unittest.TestCase):
    def setUp(self):
        self.connection = FakeConnection()
        self.store = PostgresSentinelStore(self.connection, tenant_id="izakhono-owner")

    def test_event_insert_is_tenant_scoped_and_idempotent(self):
        self.store.append_event({"at":"2026-12-31T00:00:00+00:00","hash":"a"*64,"previous_hash":"GENESIS","event":{"type":"NODE_REPORT"}})
        tenant_sql, tenant_params = self.connection.calls[0]
        sql, params = self.connection.calls[1]
        self.assertIn("set_config", tenant_sql)
        self.assertEqual(tenant_params[0], "izakhono-owner")
        self.assertIn("ON CONFLICT (tenant_id, event_hash) DO NOTHING", sql)
        self.assertEqual(params[0], "izakhono-owner")
        self.assertEqual(params[1], "a"*64)
        self.assertEqual(self.connection.commits, 1)

    def test_node_upsert_only_accepts_logical_nodes(self):
        self.store.upsert_node({"id":"NODE01","healthy":True})
        self.assertIn("set_config", self.connection.calls[0][0])
        self.assertIn("ON CONFLICT (tenant_id, node_id)", self.connection.calls[1][0])
        with self.assertRaises(ValueError):
            self.store.upsert_node({"id":"untrusted-runtime-name"})
        
    def test_secret_or_invalid_event_is_rejected_before_database_write(self):
        with self.assertRaises(ValueError):
            self.store.append_event({"hash":"a"*64,"event":"not-an-object"})
        with self.assertRaises(ValueError):
            self.store.append_event({"hash":"c"*64,"event":{"type":"BAD","access_token":"secret"}})
        with self.assertRaises(ValueError):
            self.store.upsert_node({"id":"NODE01","metadata":{"password":"secret"}})
        self.assertEqual(self.connection.calls, [])

    def test_database_failure_rolls_back(self):
        class BrokenCursor(FakeCursor):
            def execute(self, sql, params):
                raise RuntimeError("db unavailable")
        self.connection.cursor = lambda: BrokenCursor(self.connection)
        with self.assertRaises(RuntimeError):
            self.store.append_event({"hash":"b"*64,"event":{"type":"TEST"}})
        self.assertEqual(self.connection.rollbacks, 1)


if __name__ == "__main__":
    unittest.main()
