import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from owned_runtime import OwnedRuntimeUnavailable, guardian_decision, read_owned_runtime


class RpcResult:
    def __init__(self, data):
        self.data = data


class OwnedRuntimeTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.node_rows = [
            {"node_id": "NODE01", "state": "ready", "health": "healthy",
             "security_posture": "ready", "last_seen_at": "2026-12-31T18:21:00+02:00",
             "metadata": {"access_token": "must-not-escape"}, "desired_workload": {"secret": "hidden"}},
            {"node_id": "NODE02", "state": "ready", "health": "degraded",
             "security_posture": "ready", "last_seen_at": "2026-12-31T18:21:00+02:00"},
            {"node_id": "NODE99", "state": "ready", "health": "healthy",
             "security_posture": "ready", "last_seen_at": "2026-12-31T18:21:00+02:00"},
        ]
        self.overview = {
            "contracts": [
                {"service_slug": "fortress", "enabled": True},
                {"service_slug": "cloud", "enabled": False},
            ],
            "runtime": [
                {"service_slug": "fortress", "state": "verified", "health": "healthy",
                 "version": "1.0", "last_check_at": "2026-12-31T18:21:00+02:00"},
                {"service_slug": "cloud", "state": "ready", "health": "healthy"},
            ],
        }

    def rpc(self, name, params):
        self.calls.append((name, params))
        if params["p_action"] == "node_list_all":
            return RpcResult(self.node_rows)
        if params["p_action"] == "service_overview":
            return self.overview
        raise AssertionError("unexpected RPC action")

    def test_reads_existing_owner_rpc_contracts(self):
        snapshot = read_owned_runtime(self.rpc, now_epoch=1798734120)
        self.assertEqual([call[1]["p_action"] for call in self.calls],
                         ["node_list_all", "service_overview"])
        self.assertEqual(snapshot["summary"]["nodes_known"], 2)
        self.assertEqual(snapshot["summary"]["nodes_healthy"], 1)
        self.assertEqual(snapshot["summary"]["services_enabled"], 1)
        self.assertEqual(snapshot["summary"]["services_healthy"], 1)
        self.assertNotIn("metadata", snapshot["nodes"][0])
        self.assertNotIn("desired_workload", snapshot["nodes"][0])

    def test_stale_or_missing_node_heartbeat_fails_closed(self):
        self.node_rows[0]["last_seen_at"] = "2026-12-31T17:00:00+02:00"
        self.node_rows[1].pop("last_seen_at")
        snapshot = read_owned_runtime(self.rpc, now_epoch=1798734120)
        self.assertFalse(snapshot["nodes"][0]["healthy"])
        self.assertFalse(snapshot["nodes"][1]["healthy"])

    def test_unknown_and_duplicate_node_ids_are_ignored(self):
        self.node_rows.append(dict(self.node_rows[0]))
        snapshot = read_owned_runtime(self.rpc, now_epoch=1798734120)
        self.assertEqual([node["id"] for node in snapshot["nodes"]], ["NODE01", "NODE02"])

    def test_rpc_failure_is_reported_as_owned_runtime_unavailable(self):
        def broken(name, params):
            raise ConnectionError("private detail must not escape")
        with self.assertRaisesRegex(OwnedRuntimeUnavailable, "owner_runtime_rpc_failed"):
            read_owned_runtime(broken, now_epoch=1798734120)

    def test_guardian_payload_contains_only_allowlisted_node_evidence(self):
        snapshot = read_owned_runtime(self.rpc, now_epoch=1798734120)
        decision = guardian_decision(snapshot)
        self.assertEqual(decision["schema"], "izakhono.node-independence/decision/v1")
        self.assertEqual({row["id"] for row in decision["results"]}, {"NODE01", "NODE02"})
        self.assertNotIn("metadata", decision["results"][0])

    def test_invalid_guardian_snapshot_is_rejected(self):
        with self.assertRaises(ValueError):
            guardian_decision({"observed_at_epoch": "now", "nodes": []})


if __name__ == "__main__":
    unittest.main()
