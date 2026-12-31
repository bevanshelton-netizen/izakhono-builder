import importlib.util
import sys
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "policy.py"
spec = importlib.util.spec_from_file_location("sentinel_policy", MODULE)
policy = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = policy
spec.loader.exec_module(policy)


class PolicyTests(unittest.TestCase):
    def test_unhealthy_is_critical(self):
        self.assertEqual(policy.classify_health({"healthy": False}), policy.Severity.CRITICAL)

    def test_slow_is_warning(self):
        self.assertEqual(policy.classify_health({"healthy": True, "latency_ms": 3000}), policy.Severity.WARNING)

    def test_expiring_certificate_is_warning(self):
        self.assertEqual(policy.classify_health({"healthy": True, "latency_ms": 20, "tls": {"days_remaining": 10}}), policy.Severity.WARNING)

    def test_read_only_action_is_permitted(self):
        proposal = policy.ActionProposal("inspect_status", policy.ActionClass.READ_ONLY, "service:svc-a", "key-1")
        self.assertEqual(policy.authorize_proposal(proposal)[0], True)

    def test_remote_shell_is_always_denied(self):
        proposal = policy.ActionProposal("remote_shell", policy.ActionClass.REVERSIBLE, "service:svc-a", "key-2", True, True)
        self.assertEqual(policy.authorize_proposal(proposal)[0], False)

    def test_reversible_action_requires_approval_and_rollback(self):
        proposal = policy.ActionProposal("restart_service", policy.ActionClass.REVERSIBLE, "service:svc-a", "key-3")
        self.assertEqual(policy.authorize_proposal(proposal)[0], False)
        approved = policy.ActionProposal("restart_service", policy.ActionClass.REVERSIBLE, "service:svc-a", "key-4", True, True)
        self.assertEqual(policy.authorize_proposal(approved)[0], True)

    def test_unknown_read_only_action_is_denied_by_allowlist(self):
        proposal = policy.ActionProposal("anything_goes", policy.ActionClass.READ_ONLY, "service:svc-a", "key-6")
        self.assertEqual(policy.authorize_proposal(proposal), (False, "read_only_action_not_allowlisted"))

    def test_unknown_reversible_action_is_denied_by_allowlist(self):
        proposal = policy.ActionProposal("run_custom_script", policy.ActionClass.REVERSIBLE, "service:svc-a", "key-7", True, True)
        self.assertEqual(policy.authorize_proposal(proposal), (False, "reversible_action_not_allowlisted"))

    def test_unknown_action_target_is_denied(self):
        proposal = policy.ActionProposal("inspect_status", policy.ActionClass.READ_ONLY, "untrusted-target", "key-8")
        self.assertEqual(policy.authorize_proposal(proposal), (False, "action_target_not_allowlisted"))

    def test_invalid_action_class_is_denied(self):
        proposal = policy.ActionProposal("restart_service", "reversible", "service:svc-a", "key-9", True, True)
        self.assertEqual(policy.authorize_proposal(proposal), (False, "invalid_action_class"))

    def test_non_string_target_is_denied(self):
        proposal = policy.ActionProposal("inspect_status", policy.ActionClass.READ_ONLY, None, "key-10")
        self.assertEqual(policy.authorize_proposal(proposal), (False, "missing_typed_action_identity"))

    def test_destructive_action_is_denied(self):
        proposal = policy.ActionProposal("delete_data", policy.ActionClass.DESTRUCTIVE, "service:svc-a", "key-5", True, True)
        self.assertEqual(policy.authorize_proposal(proposal)[0], False)


if __name__ == "__main__":
    unittest.main()
