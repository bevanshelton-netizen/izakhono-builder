import importlib.util
import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("sentinel_owned_runtime_test", ROOT / "sentinel.py")
sentinel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sentinel)


class OwnedRuntimeIngestionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        sentinel.STATE_PATH = Path(self.temp.name)
        sentinel.EVENTS = sentinel.STATE_PATH / "events.jsonl"
        sentinel.LATEST = sentinel.STATE_PATH / "latest.json"
        sentinel.STATE = {"started_at": "test", "checks": {}, "nodes": {}, "incidents": {}, "last_run": None}
        sentinel.DATA_STORE.update({"store": None, "last_success": None, "last_error": None, "persisted": 0, "failed": 0})
        sentinel.NOTIFICATIONS.update({"dispatcher": None, "last_success": None, "last_error": None, "delivered": 0, "failed": 0})
        recent = datetime.now(timezone.utc).isoformat()
        self.nodes = [
            {"node_id": "NODE01", "state": "ready", "health": "healthy",
             "security_posture": "ready", "last_seen_at": recent},
            {"node_id": "NODE02", "state": "ready", "health": "degraded",
             "security_posture": "ready", "last_seen_at": recent},
        ]

    def tearDown(self):
        self.temp.cleanup()

    def rpc(self, name, params):
        if params["p_action"] == "node_list_all":
            return self.nodes
        if params["p_action"] == "service_overview":
            return {
                "contracts": [{"service_slug": "fortress", "enabled": True}],
                "runtime": [{"service_slug": "fortress", "state": "verified", "health": "degraded",
                             "version": "1.0", "last_check_at": datetime.now(timezone.utc).isoformat()}],
            }
        raise AssertionError("unexpected owner runtime RPC")

    def test_existing_owner_rpc_evidence_flows_into_sentinel_state_and_journal(self):
        result = sentinel.ingest_owned_runtime(self.rpc)
        self.assertTrue(sentinel.STATE["nodes"]["NODE01"]["healthy"])
        self.assertFalse(sentinel.STATE["nodes"]["NODE02"]["healthy"])
        self.assertEqual(sentinel.STATE["incidents"]["NODE02"]["status"], "OPEN")
        self.assertEqual(sentinel.STATE["incidents"]["service:fortress"]["status"], "OPEN")
        journal = [json.loads(line)["event"] for line in sentinel.EVENTS.read_text().splitlines()]
        self.assertTrue(any(event["type"] == "OWNED_SERVICE_STATE_OBSERVED" for event in journal))
        self.assertEqual(result["snapshot"]["summary"]["nodes_known"], 2)

    def test_incident_transitions_dispatch_only_through_injected_owner_notifier(self):
        sent = []
        def notifier(notification, *, idempotency_key):
            sent.append((notification, idempotency_key))
            return {"delivered": True}
        sentinel.ingest_owned_runtime(self.rpc, notifier=notifier)
        self.assertEqual(len(sent), 2)
        self.assertTrue(all(item[0]["channels"] == ["in_app"] for item in sent))
        self.assertTrue(all(item[1] == item[0]["id"] for item in sent))

    def test_failed_alert_delivery_is_recorded_without_claiming_success(self):
        def notifier(notification, *, idempotency_key):
            return {"delivered": False}
        sentinel.ingest_owned_runtime(self.rpc, notifier=notifier)
        journal = [json.loads(line)["event"] for line in sentinel.EVENTS.read_text().splitlines()]
        deferred = [event for event in journal if event["type"] == "ALERT_DELIVERY_DEFERRED"]
        self.assertEqual(len(deferred), 2)
        self.assertTrue(all(event["channel"] == "in_app" for event in deferred))

    def test_attached_owner_notifier_is_used_without_per_call_parameter(self):
        sent = []
        def notifier(notification, *, idempotency_key):
            sent.append(notification)
            return True
        sentinel.attach_notification_dispatcher(notifier)
        sentinel.ingest_owned_runtime(self.rpc)
        self.assertEqual(len(sent), 2)
        self.assertEqual(sentinel.snapshot_state()["notifications"]["delivered"], 2)

    def test_owner_rpc_failure_does_not_fabricate_a_healthy_state(self):
        def broken(name, params):
            raise ConnectionError("private detail")
        with self.assertRaisesRegex(RuntimeError, "owner_runtime_rpc_failed"):
            sentinel.ingest_owned_runtime(broken)
        self.assertEqual(sentinel.STATE["nodes"], {})
        self.assertFalse(sentinel.EVENTS.exists())


if __name__ == "__main__":
    unittest.main()
