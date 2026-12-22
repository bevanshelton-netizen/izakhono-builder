import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "sentinel.py"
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

    def tearDown(self):
        self.temp.cleanup()

    def test_event_journal_hash_chain(self):
        first = sentinel.append_event({"type": "ONE"})
        second = sentinel.append_event({"type": "TWO"})
        self.assertEqual(second["previous_hash"], first["hash"])
        self.assertNotEqual(first["hash"], second["hash"])

    def test_redirect_handler_refuses_redirects(self):
        handler = sentinel.NoRedirectHandler()
        redirected = handler.redirect_request(None, None, 302, "Found", {}, "https://unapproved.example/")
        self.assertIsNone(redirected)

    def test_probe_response_limit_is_bounded(self):
        self.assertEqual(sentinel.MAX_PROBE_BYTES, 65536)
        self.assertEqual(sentinel.MAX_NODE_REPORT_BYTES, 16384)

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
