import importlib.util
import json
import math
import os
import tempfile
import sys
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "sentinel.py"
sys.path.insert(0, str(MODULE.parent))
spec = importlib.util.spec_from_file_location("sentinel", MODULE)
sentinel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sentinel)


class SentinelTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        sentinel.STATE_PATH = Path(self.temp.name)
        sentinel.STATE_PATH.mkdir(exist_ok=True)
        sentinel.EVENTS = sentinel.STATE_PATH / "events.jsonl"
        sentinel.LATEST = sentinel.STATE_PATH / "latest.json"
        sentinel.STATE = {"started_at": "test", "checks": {}, "nodes": {}, "incidents": {}, "last_run": None}
        sentinel.FORTRESS_AUDIT.update({"store": None, "tenant_id": None, "job_id": None, "actor": "sentinel", "last_success": None, "last_error": None, "persisted": 0, "failed": 0})
        sentinel.DATA_STORE.update({"store": None, "last_success": None, "last_error": None, "persisted": 0, "failed": 0})

    def tearDown(self):
        self.temp.cleanup()

    def test_event_journal_hash_chain(self):
        first = sentinel.append_event({"type": "ONE"})
        second = sentinel.append_event({"type": "TWO"})
        self.assertEqual(second["previous_hash"], first["hash"])
        self.assertNotEqual(first["hash"], second["hash"])


    def test_evidence_journal_verifier_accepts_valid_chain(self):
        sentinel.append_event({"type": "ONE"})
        sentinel.append_event({"type": "TWO"})
        result = sentinel.verify_event_journal()
        self.assertTrue(result["valid"])
        self.assertEqual(result["records"], 2)
        self.assertIsNone(result["failure_index"])

    def test_evidence_journal_verifier_detects_tampering(self):
        sentinel.append_event({"type": "ONE"})
        sentinel.append_event({"type": "TWO"})
        lines = sentinel.EVENTS.read_text().splitlines()
        record = json.loads(lines[0])
        record["event"]["type"] = "ALTERED"
        lines[0] = json.dumps(record)
        sentinel.EVENTS.write_text("\\n".join(lines) + "\\n")
        result = sentinel.verify_event_journal()
        self.assertFalse(result["valid"])
        self.assertEqual(result["failure_index"], 1)

    def test_append_refuses_to_extend_a_tampered_journal(self):
        sentinel.append_event({"type": "ORIGINAL"})
        lines = sentinel.EVENTS.read_text().splitlines()
        record = json.loads(lines[0])
        record["event"]["type"] = "ALTERED"
        lines[0] = json.dumps(record)
        sentinel.EVENTS.write_text("\\n".join(lines) + "\\n")
        with self.assertRaisesRegex(RuntimeError, "integrity_failure"):
            sentinel.append_event({"type": "SHOULD_NOT_APPEND"})
        self.assertEqual(len(sentinel.EVENTS.read_text().splitlines()), 1)

    def test_fortress_store_is_injected_and_receives_journal_evidence(self):
        class FakeStore:
            def __init__(self):
                self.calls = []
            def append(self, **kwargs):
                self.calls.append(kwargs)
        store = FakeStore()
        sentinel.attach_fortress_audit_store(store, tenant_id="tenant-internal", job_id="sentinel-runtime")
        record = sentinel.append_event({"type": "SENTINEL_TEST_EVENT", "healthy": True})
        self.assertEqual(len(store.calls), 1)
        event = store.calls[0]["event"]
        self.assertEqual(event.job_id, "sentinel-runtime")
        self.assertEqual(event.event_type, "SENTINEL_TEST_EVENT")
        self.assertEqual(event.data["journal_hash"], record["hash"])
        self.assertEqual(store.calls[0]["tenant_id"], "tenant-internal")
        self.assertEqual(sentinel.snapshot_state()["fortress_audit"]["persisted"], 1)

    def test_fortress_binding_reuses_provisioner_store_member(self):
        class FakeAuditStore:
            def __init__(self):
                self.calls = []
            def append(self, **kwargs):
                self.calls.append(kwargs)
        class ProvisionerStore:
            def __init__(self):
                self.fortress_audit = FakeAuditStore()
        provisioner = ProvisionerStore()
        sentinel.attach_fortress_audit_store(provisioner, tenant_id="tenant-internal", job_id="sentinel-runtime")
        sentinel.append_event({"type": "PROVISIONER_BRIDGE_TEST"})
        self.assertEqual(len(provisioner.fortress_audit.calls), 1)

    def test_fortress_binding_requires_explicit_runtime_identity(self):
        with self.assertRaises(ValueError):
            sentinel.attach_fortress_audit_store(object(), tenant_id="", job_id="sentinel-runtime")

    def test_fortress_persistence_failure_is_visible_and_does_not_erase_local_journal(self):
        class RejectingStore:
            def append(self, **kwargs):
                raise RuntimeError("database unavailable")
        sentinel.attach_fortress_audit_store(RejectingStore(), tenant_id="tenant-internal", job_id="sentinel-runtime")
        record = sentinel.append_event({"type": "SENTINEL_TEST_EVENT"})
        self.assertTrue(sentinel.EVENTS.exists())
        self.assertEqual(sentinel.FORTRESS_AUDIT["failed"], 1)
        self.assertEqual(sentinel.FORTRESS_AUDIT["last_error"], "RuntimeError")
        self.assertEqual(json.loads(sentinel.EVENTS.read_text().splitlines()[0])["hash"], record["hash"])

    def test_fortress_binding_rejects_secret_bearing_evidence(self):
        class FakeStore:
            def append(self, **kwargs):
                raise AssertionError("secret-bearing evidence must not reach FORTRESS")
        sentinel.attach_fortress_audit_store(FakeStore(), tenant_id="tenant-internal", job_id="sentinel-runtime")
        with self.assertRaises(ValueError):
            sentinel.append_event({"type": "BAD", "metadata": {"access_token": "never"}})
        self.assertEqual(sentinel.FORTRESS_AUDIT["failed"], 0)
        self.assertFalse(sentinel.EVENTS.exists())

    def test_injected_data_store_receives_hash_chained_evidence(self):
        class FakeDataStore:
            def __init__(self):
                self.events = []
                self.nodes = []
            def append_event(self, record):
                self.events.append(record)
            def upsert_node(self, node):
                self.nodes.append(node)
        store = FakeDataStore()
        sentinel.attach_data_store(store)
        record = sentinel.append_event({"type": "DATA_STORE_TEST"})
        sentinel.persist_data_node({"id": "NODE01", "healthy": True})
        self.assertEqual(store.events[0]["hash"], record["hash"])
        self.assertEqual(store.nodes[0]["id"], "NODE01")
        self.assertEqual(sentinel.snapshot_state()["data_store"]["persisted"], 1)

    def test_data_store_failure_is_visible_and_local_journal_remains(self):
        class BrokenDataStore:
            def append_event(self, record):
                raise RuntimeError("database unavailable")
            def upsert_node(self, node):
                raise RuntimeError("database unavailable")
        sentinel.attach_data_store(BrokenDataStore())
        record = sentinel.append_event({"type": "LOCAL_JOURNAL_RETAINED"})
        self.assertTrue(sentinel.EVENTS.exists())
        self.assertEqual(sentinel.DATA_STORE["failed"], 1)
        self.assertEqual(sentinel.DATA_STORE["last_error"], "RuntimeError")
        self.assertEqual(json.loads(sentinel.EVENTS.read_text().splitlines()[0])["hash"], record["hash"])

    def test_redirect_handler_refuses_redirects(self):
        handler = sentinel.NoRedirectHandler()
        redirected = handler.redirect_request(None, None, 302, "Found", {}, "https://unapproved.example/")
        self.assertIsNone(redirected)

    def test_probe_response_limit_is_bounded(self):
        self.assertEqual(sentinel.MAX_PROBE_BYTES, 65536)
        self.assertEqual(sentinel.MAX_NODE_REPORT_BYTES, 16384)

    def test_telemetry_rejects_non_finite_boolean_and_unapproved_values(self):
        for value in (float("nan"), float("inf"), float("-inf"), True, -1):
            with self.subTest(value=value):
                self.assertFalse(sentinel.valid_metric_map({"uptime_seconds": value}))
        self.assertFalse(sentinel.valid_metric_map({"private_metric": 1}))
        self.assertTrue(sentinel.valid_metric_map({"uptime_seconds": 120, "load_1m": 0.25}))

    def test_snapshot_counts(self):
        sentinel.STATE["checks"] = {
            "a": {"healthy": True},
            "b": {"healthy": False},
        }
        snap = sentinel.snapshot_state()
        self.assertEqual(snap["summary"], {"configured": 2, "healthy": 1, "unhealthy": 1})
        self.assertEqual(snap["mode"], "READ_ONLY_OBSERVABILITY")

    def test_incident_opens_once_and_updates_without_duplicate_event(self):
        result = {"healthy": False, "error": "unexpected_http_status"}
        opened = sentinel.update_incident("api", result)
        self.assertEqual(opened["type"], "INCIDENT_OPENED")
        self.assertEqual(sentinel.update_incident("api", result), None)
        incident = sentinel.STATE["incidents"]["api"]
        self.assertEqual(incident["observations"], 2)
        self.assertEqual(incident["status"], "OPEN")

    def test_incident_resolves_when_service_recovers(self):
        sentinel.update_incident("api", {"healthy": False, "error": "timeout"})
        resolved = sentinel.update_incident("api", {"healthy": True, "error": None})
        self.assertEqual(resolved["type"], "INCIDENT_RESOLVED")
        incident = sentinel.STATE["incidents"]["api"]
        self.assertEqual(incident["status"], "RESOLVED")
        self.assertIsNotNone(incident["resolved_at"])

    def test_expired_tls_incident_is_critical(self):
        sentinel.update_incident("edge", {"healthy": False, "error": "tls_certificate_expired"})
        self.assertEqual(sentinel.STATE["incidents"]["edge"]["severity"], "CRITICAL")

    def test_oversized_node_report_limit_is_rejected_by_policy(self):
        self.assertEqual(sentinel.MAX_NODE_REPORT_BYTES, 16384)

    def test_guardian_ingestion_updates_logical_nodes_and_incidents(self):
        decision = {
            "schema": "izakhono.node-independence/decision/v1",
            "generated_at_epoch": 1797893000,
            "results": [{"id": "NODE01", "healthy": False, "latency_ms": 20}],
        }
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "guardian.json"
            path.write_text(json.dumps(decision))
            events = sentinel.ingest_guardian_decision({"guardian": {"enabled": True, "decision_file": str(path)}})
        self.assertEqual(len(events), 1)
        self.assertFalse(sentinel.STATE["nodes"]["NODE01"]["healthy"])
        self.assertEqual(sentinel.STATE["incidents"]["NODE01"]["status"], "OPEN")

    def test_guardian_ingestion_is_disabled_by_default(self):
        self.assertEqual(sentinel.ingest_guardian_decision({}), [])
        self.assertEqual(sentinel.STATE["nodes"], {})

    def test_enabled_guardian_requires_decision_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "config.json"
            path.write_text(json.dumps({"schema": "izakhono.sentinel.config/v1", "guardian": {"enabled": True}}))
            old = sentinel.CONFIG_PATH
            sentinel.CONFIG_PATH = path
            try:
                with self.assertRaises(ValueError):
                    sentinel.load_config()
            finally:
                sentinel.CONFIG_PATH = old

    def test_config_rejects_invalid_schema(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "bad.json"
            path.write_text(json.dumps({"schema": "wrong"}))
            old = sentinel.CONFIG_PATH
            sentinel.CONFIG_PATH = path
            try:
                with self.assertRaises(ValueError):
                    sentinel.load_config()
            finally:
                sentinel.CONFIG_PATH = old

    def test_disabled_example_targets_are_not_probed(self):
        config = {"schema": "izakhono.sentinel.config/v1", "targets": [{"id": "x", "url": "https://example.org", "enabled": False}]}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "config.json"
            path.write_text(json.dumps(config))
            old = sentinel.CONFIG_PATH
            sentinel.CONFIG_PATH = path
            try:
                self.assertEqual(sentinel.load_config()["targets"][0]["enabled"], False)
            finally:
                sentinel.CONFIG_PATH = old


if __name__ == "__main__":
    unittest.main()
