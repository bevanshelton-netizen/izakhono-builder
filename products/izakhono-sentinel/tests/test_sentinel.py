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
        sentinel.STATE = {"started_at": "test", "checks": {}, "nodes": {}, "last_run": None}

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
