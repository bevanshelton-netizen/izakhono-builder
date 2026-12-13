import os
import unittest
from concurrent.futures import ThreadPoolExecutor

import psycopg

from job_store import StoredJob
from postgres_job_queue import PostgresJobQueue

DSN = os.environ.get("DATABASE_URL", "")


@unittest.skipUnless(DSN, "DATABASE_URL is not configured")
class PostgresQueueIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.connection = psycopg.connect(DSN)
        with cls.connection.cursor() as cur:
            cur.execute("DROP TABLE IF EXISTS provisioner_queue CASCADE")
            cur.execute("DROP TABLE IF EXISTS provisioner_jobs CASCADE")
            cur.execute("""
                CREATE TABLE provisioner_jobs (
                    job_id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    state TEXT NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
                    next_attempt_at TIMESTAMPTZ NULL
                )
            """)
            cur.execute("""
                CREATE TABLE provisioner_queue (
                    job_id TEXT PRIMARY KEY REFERENCES provisioner_jobs(job_id) ON DELETE CASCADE,
                    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    attempts INTEGER NOT NULL DEFAULT 0,
                    lease_id TEXT NULL,
                    lease_until TIMESTAMPTZ NULL,
                    last_error_code TEXT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            """)
        cls.connection.commit()

    @classmethod
    def tearDownClass(cls):
        with cls.connection.cursor() as cur:
            cur.execute("DROP TABLE IF EXISTS provisioner_queue CASCADE")
            cur.execute("DROP TABLE IF EXISTS provisioner_jobs CASCADE")
        cls.connection.commit()
        cls.connection.close()

    def setUp(self):
        with self.connection.cursor() as cur:
            cur.execute("TRUNCATE provisioner_queue, provisioner_jobs CASCADE")
        self.connection.commit()
        self.queue = PostgresJobQueue(self.connection, lease_seconds=30)

    def insert_job(self, job_id, state="PAYMENT_VERIFIED"):
        with self.connection.cursor() as cur:
            cur.execute(
                """INSERT INTO provisioner_jobs(job_id,tenant_id,idempotency_key,state)
                   VALUES (%s,%s,%s,%s)""",
                (job_id, "tenant-test", "idem-" + job_id, state),
            )
            cur.execute(
                "INSERT INTO provisioner_queue(job_id,available_at) VALUES (%s,NOW()-interval '1 second')",
                (job_id,),
            )
        self.connection.commit()

    def test_terminal_rows_are_not_claimed_and_complete_deletes_by_lease(self):
        self.insert_job("blocked-job", "BLOCKED")
        self.insert_job("handover-job", "HANDOVER_READY")
        self.insert_job("active-job", "PAYMENT_VERIFIED")

        claimed = self.queue.claim("worker-terminal-test")
        self.assertIsNotNone(claimed)
        job, lease_id = claimed
        self.assertEqual(job.job_id, "active-job")
        self.queue.complete(job.job_id, lease_id)

        with self.connection.cursor() as cur:
            cur.execute("SELECT job_id FROM provisioner_queue ORDER BY job_id")
            remaining = [row[0] for row in cur.fetchall()]
        self.assertEqual(remaining, ["blocked-job", "handover-job"])

        self.assertIsNone(self.queue.claim("worker-terminal-test"))

    def test_verified_job_requeue_preserves_row_and_releases_lease(self):
        self.insert_job("verified-job")
        claimed = self.queue.claim("worker-requeue-test")
        job, lease_id = claimed
        with self.connection.cursor() as cur:
            cur.execute("UPDATE provisioner_jobs SET state='TENANT_CREATED' WHERE job_id=%s", (job.job_id,))
        self.connection.commit()

        self.queue.requeue(job.job_id, lease_id)
        with self.connection.cursor() as cur:
            cur.execute("SELECT lease_id,lease_until FROM provisioner_queue WHERE job_id=%s", (job.job_id,))
            row = cur.fetchone()
        self.assertEqual(row, (None, None))

        next_claim = self.queue.claim("worker-next-stage")
        self.assertIsNotNone(next_claim)
        self.assertEqual(next_claim[0].job_id, "verified-job")
        self.assertNotEqual(next_claim[1], lease_id)

    def test_lease_mismatch_cannot_delete_queue_row(self):
        self.insert_job("lease-job")
        job, lease_id = self.queue.claim("worker-lease-test")
        with self.assertRaisesRegex(RuntimeError, "QUEUE_LEASE_LOST"):
            self.queue.complete(job.job_id, "wrong-lease")
        with self.connection.cursor() as cur:
            cur.execute("SELECT lease_id FROM provisioner_queue WHERE job_id=%s", (job.job_id,))
            self.assertEqual(cur.fetchone()[0], lease_id)

    def test_expired_lease_recovers_and_job_can_be_claimed_again(self):
        self.insert_job("recover-job")
        job, first_lease = self.queue.claim("worker-before-restart")
        with self.connection.cursor() as cur:
            cur.execute(
                "UPDATE provisioner_queue SET lease_until=NOW()-interval '1 second' WHERE job_id=%s",
                (job.job_id,),
            )
        self.connection.commit()

        self.assertEqual(self.queue.recover_expired(), 1)
        recovered = self.queue.claim("worker-after-restart")
        self.assertIsNotNone(recovered)
        self.assertEqual(recovered[0].job_id, "recover-job")
        self.assertNotEqual(recovered[1], first_lease)

    def test_concurrent_workers_receive_distinct_jobs(self):
        self.insert_job("concurrent-a")
        self.insert_job("concurrent-b")

        def claim(worker_id):
            connection = psycopg.connect(DSN)
            try:
                return PostgresJobQueue(connection).claim(worker_id)
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(claim, ["worker-a", "worker-b"]))
        claimed_ids = [item[0].job_id for item in results if item]
        self.assertEqual(len(claimed_ids), 2)
        self.assertEqual(len(set(claimed_ids)), 2)


if __name__ == "__main__":
    unittest.main()
