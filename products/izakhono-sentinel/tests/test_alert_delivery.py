import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from alert_delivery import build_incident_notification, dispatch_incident_alert


class AlertDeliveryTests(unittest.TestCase):
    def setUp(self):
        self.opened = {
            "type": "INCIDENT_OPENED",
            "id": "inc_0123456789abcdef",
            "target_id": "service:fortress",
            "severity": "CRITICAL",
            "opened_at": "2026-12-31T16:00:00+00:00",
            "last_error": "sensitive details must not be forwarded",
            "metadata": {"access_token": "must-not-escape"},
        }

    def test_critical_incident_is_in_app_only_and_secret_free(self):
        notification, key = build_incident_notification(self.opened)
        self.assertEqual(notification["channels"], ["in_app"])
        self.assertEqual(notification["priority"], "urgent")
        self.assertIn("service:fortress", notification["title"])
        self.assertNotIn("last_error", notification)
        self.assertNotIn("metadata", notification)
        self.assertTrue(key.startswith("sentinel-alert-"))

    def test_idempotency_key_is_stable_for_same_transition(self):
        first = build_incident_notification(self.opened)[1]
        second = build_incident_notification(self.opened)[1]
        self.assertEqual(first, second)

    def test_resolved_incident_uses_recovery_notification(self):
        event = {
            "type": "INCIDENT_RESOLVED",
            "id": "inc_0123456789abcdef",
            "target_id": "NODE01",
            "resolved_at": "2026-12-31T16:05:00+00:00",
        }
        notification, _ = build_incident_notification(event)
        self.assertEqual(notification["type"], "success")
        self.assertEqual(notification["priority"], "normal")
        self.assertEqual(notification["channels"], ["in_app"])

    def test_unsupported_transition_and_target_are_rejected(self):
        with self.assertRaises(ValueError):
            build_incident_notification({**self.opened, "type": "JOB_EXECUTED"})
        with self.assertRaises(ValueError):
            build_incident_notification({**self.opened, "target_id": "arbitrary-target"})
        with self.assertRaises(ValueError):
            build_incident_notification({**self.opened, "target_id": "service:<script>"})

    def test_notifier_is_injected_and_receives_idempotency_key(self):
        calls = []
        def notifier(notification, *, idempotency_key):
            calls.append((notification, idempotency_key))
            return {"delivered": True}
        self.assertTrue(dispatch_incident_alert(notifier, self.opened))
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][0]["channels"], ["in_app"])
        self.assertEqual(calls[0][1], calls[0][0]["id"])

    def test_missing_or_failed_notifier_is_not_reported_as_delivered(self):
        self.assertFalse(dispatch_incident_alert(None, self.opened))
        def broken(notification, *, idempotency_key):
            raise RuntimeError("private transport detail")
        self.assertFalse(dispatch_incident_alert(broken, self.opened))

    def test_unconfirmed_delivery_is_not_reported_as_success(self):
        self.assertFalse(dispatch_incident_alert(lambda notification, **kw: {"delivered": False}, self.opened))


if __name__ == "__main__":
    unittest.main()
