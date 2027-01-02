"""PostgreSQL integration tests for FORTRESS audit immutability and tenant scope."""
import os
import unittest

import psycopg

from fortress_audit_store import FortressAuditStore
from job_store import AuditEvent

DSN = os.environ.get("PROVISIONER_TEST_DSN", "")


@unittest.skipUnless(DSN, "PROVISIONER_TEST_DSN is not configured")
class FortressAuditStoreIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.connection = psycopg.connect(DSN)
        with cls.connection.cursor() as cur:
            cur.execute("DROP TABLE IF EXISTS fortress_audit_events CASCADE")
        cls.connection.commit()
        cls.store = FortressAuditStore(cls.connection)
        cls.store.initialize()

    @classmethod
    def tearDownClass(cls):
        with cls.connection.cursor() as cur:
            cur.execute("DROP TABLE IF EXISTS fortress_audit_events CASCADE")
        cls.connection.commit()
        cls.connection.close()

    def setUp(self):
        self.event = AuditEvent(
            event_id=f"event-{self._testMethodName}",
            job_id=f"job-{self._testMethodName}",
            event_type="RELEASE_REVIEW",
            state="ACCEPTED_FOR_REVIEW",
            observed_at="2026-12-26T12:00:00+00:00",
            data={"release_digest": "sha256:" + "a" * 64},
        )

    def test_append_and_tenant_scoped_read(self):
        self.store.append(event=self.event, tenant_id="tenant-a", operation_id="op-1", actor="fortress")
        self.assertEqual(len(self.store.events(self.event.job_id, "tenant-a")), 1)
        self.assertEqual(self.store.events(self.event.job_id, "tenant-b"), [])

    def test_replay_is_idempotent_only_for_identical_event(self):
        self.store.append(event=self.event, tenant_id="tenant-a", operation_id="op-1", actor="fortress")
        self.store.append(event=self.event, tenant_id="tenant-a", operation_id="op-1", actor="fortress")
        altered = AuditEvent(**{**self.event.__dict__, "state": "REJECTED"})
        with self.assertRaisesRegex(ValueError, "EVENT_ID_CONFLICT"):
            self.store.append(event=altered, tenant_id="tenant-a", operation_id="op-1", actor="fortress")

    def test_database_rejects_update_delete_and_truncate(self):
        self.store.append(event=self.event, tenant_id="tenant-a", operation_id="op-1", actor="fortress")
        statements = (
            ("UPDATE fortress_audit_events SET state='ALTERED' WHERE event_id=%s", (self.event.event_id,)),
            ("DELETE FROM fortress_audit_events WHERE event_id=%s", (self.event.event_id,)),
            ("TRUNCATE fortress_audit_events", ()),
        )
        for statement, params in statements:
            with self.assertRaises(psycopg.Error):
                try:
                    with self.connection.cursor() as cur:
                        cur.execute(statement, params)
                finally:
                    self.connection.rollback()

    def test_secret_fields_are_rejected_before_persistence(self):
        secret_event = AuditEvent(
            **{**self.event.__dict__, "event_id": f"event-secret-{self._testMethodName}",
               "data": {"nested": {"private_key": "never-store"}}}
        )
        with self.assertRaisesRegex(ValueError, "secret field prohibited"):
            self.store.append(event=secret_event, tenant_id="tenant-a", operation_id="op-secret", actor="fortress")


if __name__ == "__main__":
    unittest.main()
