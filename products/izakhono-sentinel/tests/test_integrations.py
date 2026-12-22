import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "integrations.py"
spec = importlib.util.spec_from_file_location("sentinel_integrations", MODULE)
integrations = importlib.util.module_from_spec(spec)
import sys
sys.modules[spec.name] = integrations
spec.loader.exec_module(integrations)
PROVISIONER_DIR = Path(__file__).resolve().parents[3] / "infra" / "provisioner"
sys.path.insert(0, str(PROVISIONER_DIR))
from fortress_audit_store import FortressAuditStore


class IntegrationTests(unittest.TestCase):
    def decision(self):
        return {
            "schema": integrations.GUARDIAN_SCHEMA,
            "generated_at_epoch": 1797893000,
            "selected_node": "NODE01",
            "results": [
                {"id": "NODE01", "healthy": True, "latency_ms": 12.5},
                {"id": "NODE02", "healthy": False, "latency_ms": 45},
            ],
        }

    def test_guardian_decision_translates_to_events(self):
        events = integrations.guardian_events(self.decision())
        self.assertEqual([e["node_id"] for e in events], ["NODE01", "NODE02"])
        self.assertTrue(events[0]["healthy"])
        self.assertFalse(events[1]["healthy"])

    def test_bounded_guardian_decision_file_is_read(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "decision.json"
            path.write_text(json.dumps(self.decision()))
            events = integrations.read_guardian_decision_file(path)
            self.assertEqual(len(events), 2)

    def test_guardian_decision_file_rejects_oversize(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "decision.json"
            path.write_bytes(b" " * (integrations.MAX_GUARDIAN_DECISION_BYTES + 1))
            with self.assertRaises(ValueError):
                integrations.read_guardian_decision_file(path)

    def test_guardian_decision_file_rejects_symlink(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "target.json"
            target.write_text(json.dumps(self.decision()))
            link = Path(folder) / "link.json"
            link.symlink_to(target)
            with self.assertRaises(ValueError):
                integrations.read_guardian_decision_file(link)

    def test_unknown_node_rejected(self):
        payload = self.decision()
        payload["results"][0]["id"] = "NODE99"
        with self.assertRaises(ValueError):
            integrations.parse_guardian_decision(payload)

    def test_duplicate_node_rejected(self):
        payload = self.decision()
        payload["results"][1]["id"] = "NODE01"
        with self.assertRaises(ValueError):
            integrations.parse_guardian_decision(payload)

    def test_fortress_sink_receives_minimal_record(self):
        captured = []
        integrations.emit_fortress_audit(
            captured.append, event_id="e1", event_type="NODE_HEALTH",
            actor="sentinel", target_id="NODE01", state="OBSERVED",
            metadata={"healthy": True},
        )
        self.assertEqual(captured[0]["event_id"], "e1")



    def test_adapter_accepts_actual_fortress_audit_store_contract(self):
        class Cursor:
            def __init__(self, connection):
                self.connection = connection
            def __enter__(self):
                return self
            def __exit__(self, *_):
                return False
            def execute(self, statement, params=None):
                self.connection.executed.append((statement, params))
        class Connection:
            def __init__(self):
                self.executed = []
                self.commits = 0
            def cursor(self):
                return Cursor(self)
            def commit(self):
                self.commits += 1
        connection = Connection()
        store = FortressAuditStore(connection)
        event_id = integrations.emit_fortress_store_audit(
            store, job_id="sentinel-runtime", tenant_id="tenant-internal",
            operation_id="op-123", event_type="SENTINEL_EVENT",
            state="OBSERVED", metadata={"journal_hash": "abc123"},
        )
        self.assertEqual(connection.commits, 1)
        self.assertEqual(len(connection.executed), 1)
        statement, params = connection.executed[0]
        self.assertIn("INSERT INTO fortress_audit_events", statement)
        self.assertEqual(params[0], event_id)
        self.assertEqual(params[1], "sentinel-runtime")
        self.assertEqual(params[2], "tenant-internal")
        self.assertEqual(params[3], "op-123")
        self.assertEqual(params[4], "SENTINEL_EVENT")

    def test_fortress_postgres_store_adapter_uses_injected_store(self):
        class FakeStore:
            def __init__(self):
                self.calls = []
            def append(self, **kwargs):
                self.calls.append(kwargs)
        store = FakeStore()
        event_id = integrations.emit_fortress_store_audit(
            store, job_id="job-1", tenant_id="tenant-1",
            operation_id="op-1", event_type="NODE_HEALTH",
            state="OBSERVED", metadata={"node_id": "NODE01", "healthy": True},
        )
        self.assertEqual(len(store.calls), 1)
        call = store.calls[0]
        self.assertEqual(call["event"].event_id, event_id)
        self.assertEqual(call["event"].job_id, "job-1")
        self.assertEqual(call["tenant_id"], "tenant-1")
        self.assertEqual(call["operation_id"], "op-1")
        self.assertEqual(call["actor"], "sentinel")
        self.assertEqual(call["adapter"], "izakhono-sentinel")

    def test_fortress_postgres_store_adapter_rejects_secret_metadata(self):
        class FakeStore:
            def append(self, **kwargs):
                raise AssertionError("store must not be called")
        with self.assertRaises(ValueError):
            integrations.emit_fortress_store_audit(
                FakeStore(), job_id="job-1", tenant_id="tenant-1",
                operation_id="op-1", event_type="NODE_HEALTH",
                state="OBSERVED", metadata={"nested": {"access_token": "secret"}},
            )

    def test_fortress_postgres_store_adapter_requires_store_contract(self):
        with self.assertRaises(TypeError):
            integrations.emit_fortress_store_audit(
                object(), job_id="job-1", tenant_id="tenant-1",
                operation_id="op-1", event_type="NODE_HEALTH", state="OBSERVED",
            )

    def test_fortress_bridge_rejects_secret_metadata(self):
        with self.assertRaises(ValueError):
            integrations.emit_fortress_audit(
                lambda _: None, event_id="e1", event_type="NODE_HEALTH",
                actor="sentinel", target_id="NODE01", state="OBSERVED",
                metadata={"token": "must-not-be-audited"},
            )

    def test_fortress_bridge_rejects_unknown_target(self):
        with self.assertRaises(ValueError):
            integrations.emit_fortress_audit(
                lambda _: None, event_id="e1", event_type="NODE_HEALTH",
                actor="sentinel", target_id="NODE99", state="OBSERVED",
            )


if __name__ == "__main__":
    unittest.main()
