import unittest

from job_store import StoredJob
from postgres_job_queue import PostgresJobQueue
from durable_worker_runtime import DurableProvisionerWorker
from worker_runtime import WorkerResult


class FakeCursor:
    def __init__(self, rowcount=1, row=None):
        self.rowcount = rowcount
        self.row = row
        self.sql = []
    def __enter__(self): return self
    def __exit__(self, *args): return False
    def execute(self, query, params=None): self.sql.append((query, params))
    def fetchone(self): return self.row


class FakeConnection:
    def __init__(self, rowcount=1, row=None):
        self.cur = FakeCursor(rowcount=rowcount, row=row)
        self.commits = 0
    def cursor(self): return self.cur
    def commit(self): self.commits += 1


class QueueLifecycleTests(unittest.TestCase):
    def test_complete_deletes_only_the_row_owned_by_the_active_lease(self):
        connection = FakeConnection(rowcount=1)
        PostgresJobQueue(connection).complete("job-1", "worker:lease")
        sql, params = connection.cur.sql[-1]
        self.assertIn("DELETE FROM provisioner_queue", sql)
        self.assertIn("WHERE job_id=%s AND lease_id=%s", sql)
        self.assertEqual(params, ("job-1", "worker:lease"))
        self.assertEqual(connection.commits, 1)

    def test_complete_rejects_a_lost_or_mismatched_lease(self):
        connection = FakeConnection(rowcount=0)
        with self.assertRaisesRegex(RuntimeError, "QUEUE_LEASE_LOST"):
            PostgresJobQueue(connection).complete("job-1", "wrong-lease")
        self.assertEqual(connection.commits, 0)

    def test_requeue_atomically_releases_the_lease_and_makes_next_stage_available(self):
        connection = FakeConnection(rowcount=1)
        PostgresJobQueue(connection).requeue("job-2", "worker:lease", None)
        sql, params = connection.cur.sql[-1]
        self.assertIn("UPDATE provisioner_queue", sql)
        self.assertIn("lease_id=NULL", sql)
        self.assertIn("lease_until=NULL", sql)
        self.assertIn("available_at=COALESCE(%s::timestamptz,NOW())", sql)
        self.assertEqual(params, (None, "job-2", "worker:lease"))
        self.assertEqual(connection.commits, 1)

    def test_claim_query_excludes_already_terminal_job_states(self):
        connection = FakeConnection(row=None)
        self.assertIsNone(PostgresJobQueue(connection).claim("worker-a"))
        sql = connection.cur.sql[0][0]
        self.assertIn("JOIN provisioner_jobs AS j", sql)
        self.assertIn("j.state NOT IN ('HANDOVER_READY', 'BLOCKED')", sql)

    def test_terminal_jobs_cannot_be_enqueued_again(self):
        connection = FakeConnection()
        terminal = StoredJob("job-3", "tenant", "idem", state="BLOCKED")
        with self.assertRaisesRegex(ValueError, "TERMINAL_JOB_CANNOT_BE_ENQUEUED"):
            PostgresJobQueue(connection).enqueue(terminal)
        self.assertEqual(connection.cur.sql, [])


class FakeWorker:
    def __init__(self, result): self.result = result
    def process_job(self, job): return self.result


class FakeQueue:
    def __init__(self, job):
        self.job = job
        self.completed = []
        self.requeued = []
        self.released = []
    def claim(self, worker_id): return (self.job, "lease-1")
    def complete(self, job_id, lease_id): self.completed.append((job_id, lease_id))
    def requeue(self, job_id, lease_id, available_at=None): self.requeued.append((job_id, lease_id, available_at))
    def release(self, job_id, lease_id, available_at=None, error_code=None): self.released.append((job_id, lease_id, available_at, error_code))
    def recover_expired(self): return 0


class DurableWorkerLifecycleTests(unittest.TestCase):
    def run_with_status(self, status):
        job = StoredJob("job-4", "tenant", "idem")
        queue = FakeQueue(job)
        durable = DurableProvisionerWorker(object(), queue, "worker-a", {}, {})
        durable.worker = FakeWorker(WorkerResult(job.job_id, job.state, status))
        self.assertTrue(durable.run_once())
        return queue

    def test_verified_progress_requeues_instead_of_completing(self):
        queue = self.run_with_status("verified")
        self.assertEqual(len(queue.requeued), 1)
        self.assertEqual(queue.completed, [])

    def test_terminal_outcomes_remove_the_queue_item(self):
        for status in ("accepted", "blocked", "terminal"):
            with self.subTest(status=status):
                queue = self.run_with_status(status)
                self.assertEqual(queue.completed, [("job-4", "lease-1")])
                self.assertEqual(queue.requeued, [])

    def test_retry_outcomes_release_for_a_later_attempt(self):
        queue = self.run_with_status("retry")
        self.assertEqual(len(queue.released), 1)
        self.assertEqual(queue.completed, [])


if __name__ == "__main__":
    unittest.main()
