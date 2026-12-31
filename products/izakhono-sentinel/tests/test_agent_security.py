import tempfile
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from agent_security import AgentCredentialStore, sign_request


class AgentSecurityTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.now = [1_800_000_000]
        self.store = AgentCredentialStore(Path(self.temp.name), clock=lambda: self.now[0])

    def tearDown(self):
        self.temp.cleanup()

    def test_enrollment_issues_random_secret_and_persists_only_hash(self):
        credential_id, token = self.store.enroll("NODE01")
        self.assertTrue(credential_id.startswith("agent_"))
        self.assertGreaterEqual(len(token), 32)
        persisted = (Path(self.temp.name) / "agent-credentials.json").read_text()
        self.assertNotIn(token, persisted)

    @unittest.skipUnless(hasattr(__import__("os"), "O_NOFOLLOW"), "O_NOFOLLOW is unavailable")
    def test_state_writer_refuses_symlinked_temporary_file(self):
        import os
        protected = Path(self.temp.name) / "protected.txt"
        protected.write_text("untouched")
        temporary = self.store.credentials_file.with_suffix(".json.tmp")
        temporary.symlink_to(protected)
        with self.assertRaises(OSError):
            self.store.enroll("NODE01")
        self.assertEqual(protected.read_text(), "untouched")
        self.assertTrue(temporary.is_symlink())

    def test_security_directory_rejects_symlink(self):
        import os
        target = Path(self.temp.name) / "target"
        target.mkdir()
        alias = Path(self.temp.name) / "alias"
        alias.symlink_to(target, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "directory_must_not_be_symlink"):
            AgentCredentialStore(alias)

    def test_security_state_files_must_not_be_group_or_world_readable(self):
        import os
        self.store.enroll("NODE01")
        os.chmod(self.store.credentials_file, 0o644)
        with self.assertRaisesRegex(ValueError, "state_unavailable"):
            self.store._read(self.store.credentials_file)

    def test_signed_report_is_accepted_once_and_replay_rejected(self):
        _, token = self.store.enroll("NODE02")
        body = b'{"id":"NODE02","healthy":true}'
        timestamp, nonce = str(self.now[0]), "nonce_value_that_is_long_enough_123"
        signature = sign_request(token, body, timestamp=timestamp, nonce=nonce)
        self.assertTrue(self.store.verify("NODE02", token, body, timestamp, nonce, signature))
        self.assertFalse(self.store.verify("NODE02", token, body, timestamp, nonce, signature))

    def test_malformed_credential_record_fails_closed(self):
        _, token = self.store.enroll("NODE01")
        self.store.credentials_file.write_text(json.dumps({"NODE01": "corrupt"}))
        timestamp, nonce = str(self.now[0]), "malformed_credential_nonce_123456"
        body = b"{}"
        signature = sign_request(token, body, timestamp=timestamp, nonce=nonce)
        self.assertFalse(self.store.verify("NODE01", token, body, timestamp, nonce, signature))

    def test_malformed_nonce_state_fails_closed(self):
        _, token = self.store.enroll("NODE02")
        self.store.nonces_file.write_text(json.dumps({"NODE02": ["not-a-nonce-map"]}))
        import os
        os.chmod(self.store.nonces_file, 0o600)
        timestamp, nonce = str(self.now[0]), "malformed_nonce_state_value_123456"
        body = b"{}"
        signature = sign_request(token, body, timestamp=timestamp, nonce=nonce)
        self.assertFalse(self.store.verify("NODE02", token, body, timestamp, nonce, signature))

    def test_signature_cannot_be_reused_for_changed_body(self):
        _, token = self.store.enroll("NODE03")
        timestamp, nonce = str(self.now[0]), "another_nonce_value_long_enough_123"
        signature = sign_request(token, b'{"id":"NODE03"}', timestamp=timestamp, nonce=nonce)
        self.assertFalse(self.store.verify("NODE03", token, b'{"id":"NODE03","healthy":false}', timestamp, nonce, signature))

    def test_expired_timestamp_rejected(self):
        _, token = self.store.enroll("NODE04")
        timestamp, nonce = str(self.now[0] - 301), "expired_nonce_value_long_enough_123"
        signature = sign_request(token, b"{}", timestamp=timestamp, nonce=nonce)
        self.assertFalse(self.store.verify("NODE04", token, b"{}", timestamp, nonce, signature))

    def test_revoked_credential_rejected(self):
        _, token = self.store.enroll("NODE01")
        self.assertTrue(self.store.revoke("NODE01"))
        timestamp, nonce = str(self.now[0]), "revoked_nonce_value_long_enough_123"
        signature = sign_request(token, b"{}", timestamp=timestamp, nonce=nonce)
        self.assertFalse(self.store.verify("NODE01", token, b"{}", timestamp, nonce, signature))

    def test_nonce_replay_survives_store_restart(self):
        _, token = self.store.enroll("NODE01")
        timestamp, nonce = str(self.now[0]), "restart_nonce_value_long_enough_123"
        body = b"{}"
        signature = sign_request(token, body, timestamp=timestamp, nonce=nonce)
        self.assertTrue(self.store.verify("NODE01", token, body, timestamp, nonce, signature))
        restarted = AgentCredentialStore(Path(self.temp.name), clock=lambda: self.now[0])
        self.assertFalse(restarted.verify("NODE01", token, body, timestamp, nonce, signature))


if __name__ == "__main__":
    unittest.main()
