import importlib.util
import sys
import unittest
import math
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "runtime_agent.py"
sys.path.insert(0, str(MODULE.parent))
spec = importlib.util.spec_from_file_location("sentinel_runtime_agent", MODULE)
agent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)


class RuntimeAgentTests(unittest.TestCase):
    def config(self):
        return {
            "logical_node_id": "NODE01",
            "role": "software-control-plane",
            "runtime_binding": "approved-runtime-binding",
        }

    def test_report_preserves_logical_identity_separately_from_runtime(self):
        report = agent.build_report(self.config(), {"uptime_seconds": 10})
        self.assertEqual(report["id"], "NODE01")
        self.assertEqual(report["identity_type"], "software-runtime")
        self.assertTrue(report["runtime_host_is_separate"])
        self.assertEqual(report["runtime_binding"], "approved-runtime-binding")

    def test_unknown_logical_identity_rejected(self):
        config = self.config()
        config["logical_node_id"] = "NODE99"
        with self.assertRaises(ValueError):
            agent.build_report(config, {})

    def test_sensitive_or_unapproved_metrics_rejected(self):
        with self.assertRaises(ValueError):
            agent.build_report(self.config(), {"process_command_line": "private"})
        
    def test_negative_metric_rejected(self):
        with self.assertRaises(ValueError):
            agent.build_report(self.config(), {"uptime_seconds": -1})

    def test_non_finite_and_boolean_metrics_are_rejected(self):
        for value in (float("nan"), float("inf"), float("-inf"), True):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    agent.build_report(self.config(), {"uptime_seconds": value})

    def test_metric_collection_is_bounded_to_allowlisted_keys(self):
        metrics = agent.collect_metrics("/")
        self.assertLessEqual(set(metrics), agent.ALLOWED_METRICS)
        self.assertTrue(all(isinstance(v, (int, float)) and v >= 0 for v in metrics.values()))

    def test_external_http_endpoint_rejected(self):
        with self.assertRaises(ValueError):
            agent.send_report("http://example.com", "x" * 32, {})


if __name__ == "__main__":
    unittest.main()
