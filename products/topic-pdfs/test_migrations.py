# Checkout migration tests include a single-pending-order invariant for iKhokha product orders.
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = [
    ROOT / "migrations/0032_topic_pdf_generation_jobs.sql",
    ROOT / "migrations/0033_topic_pdf_job_execution_and_reviews.sql",
    ROOT / "migrations/0034_topic_pdf_idempotency_and_specialist_evidence.sql",
    ROOT / "migrations/0035_topic_pdf_render_storage.sql",
    ROOT / "migrations/0036_topic_pdf_customer_auth_limits.sql",
    ROOT / "migrations/0037_topic_pdf_customer_fulfilment.sql",
    ROOT / "migrations/0038_topic_pdf_sale_edition_release.sql",
    ROOT / "migrations/0039_topic_pdf_checkout_orders.sql",
]


class TopicPdfMigrationTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.execute("CREATE TABLE builder_customers (id TEXT PRIMARY KEY)")
        for migration in MIGRATIONS:
            self.db.executescript(migration.read_text(encoding="utf-8"))

    def tearDown(self):
        self.db.close()

    def test_migrations_apply_and_expected_columns_exist(self):
        job_columns = {row[1] for row in self.db.execute("PRAGMA table_info(topic_pdf_generation_jobs)")}
        self.assertTrue({
            "attempt_count", "next_attempt_at", "lease_until", "last_error",
            "manuscript_json", "research_json", "idempotency_key",
            "pdf_storage_key", "pdf_sha256", "pdf_bytes", "render_attempt_count",
        }.issubset(job_columns))
        review_columns = {row[1] for row in self.db.execute("PRAGMA table_info(topic_pdf_review_decisions)")}
        self.assertTrue({"specialist_reviewer_name", "specialist_credentials", "specialist_reviewed_at"}.issubset(review_columns))
        self.assertIsNotNone(self.db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='topic_pdf_auth_rate_limits'").fetchone())
        entitlement_columns = {row[1] for row in self.db.execute("PRAGMA table_info(topic_pdf_customer_entitlements)")}
        self.assertTrue({"customer_id", "publication_id", "payment_reference", "status", "purchased_at"}.issubset(entitlement_columns))
        self.assertIsNotNone(self.db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='topic_pdf_download_events'").fetchone())
        order_columns = {row[1] for row in self.db.execute("PRAGMA table_info(topic_pdf_checkout_orders)")}
        self.assertTrue({"customer_id", "publication_id", "billing_country", "billing_verification_id", "amount_minor", "currency", "intent_id", "idempotency_key", "checkout_url", "status"}.issubset(order_columns))
        publication_columns = {row[1] for row in self.db.execute("PRAGMA table_info(topic_pdf_publications)")}
        self.assertTrue({"sale_storage_key", "sale_sha256", "sale_bytes", "sale_rendered_at", "published_at", "published_by", "sale_render_last_error"}.issubset(publication_columns))

    def test_only_one_pending_checkout_per_customer_and_product(self):
        self.db.execute("INSERT INTO builder_customers(id) VALUES('customer_checkout')")
        self.db.execute(
            "INSERT INTO topic_pdf_generation_jobs(id,request_json,plan_json,status,risk_level,request_fingerprint) VALUES('job_checkout','{}','{}','approved','standard','fingerprint_checkout')"
        )
        self.db.execute(
            "INSERT INTO topic_pdf_publications(id,job_id,slug,title,language,geography,version,status) VALUES('pub_checkout','job_checkout','checkout-guide-123456','Checkout guide','English','South Africa','1.0','published')"
        )
        base = ("customer_checkout", "pub_checkout", "south_africa", "ZA", "verified_123", 10000, "ZAR", "topic-pdfs", "key_checkout_1", "creating", "2026-11-29T00:00:00Z", "2026-11-29T00:00:00Z")
        self.db.execute(
            "INSERT INTO topic_pdf_checkout_orders(id,customer_id,publication_id,market,billing_country,billing_verification_id,amount_minor,currency,merchant_slug,idempotency_key,status,created_at,updated_at) VALUES('order_1',?,?,?,?,?,?,?,?,?,?,?,?)",
            base,
        )
        second = list(base)
        second[8] = "key_checkout_2"
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO topic_pdf_checkout_orders(id,customer_id,publication_id,market,billing_country,billing_verification_id,amount_minor,currency,merchant_slug,idempotency_key,status,created_at,updated_at) VALUES('order_2',?,?,?,?,?,?,?,?,?,?,?,?)",
                tuple(second),
            )
        self.db.execute("UPDATE topic_pdf_checkout_orders SET status='failed' WHERE id='order_1'")
        self.db.execute(
            "INSERT INTO topic_pdf_checkout_orders(id,customer_id,publication_id,market,billing_country,billing_verification_id,amount_minor,currency,merchant_slug,idempotency_key,status,created_at,updated_at) VALUES('order_2',?,?,?,?,?,?,?,?,?,?,?,?)",
            tuple(second),
        )

    def test_customer_idempotency_key_is_unique(self):
        values = ("job_1", "{}", "{}", "requested", "standard", "customer_1", "fingerprint_1", "request-key-0001")
        self.db.execute(
            "INSERT INTO topic_pdf_generation_jobs(id,request_json,plan_json,status,risk_level,requested_by,request_fingerprint,idempotency_key) VALUES(?,?,?,?,?,?,?,?)",
            values,
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO topic_pdf_generation_jobs(id,request_json,plan_json,status,risk_level,requested_by,request_fingerprint,idempotency_key) VALUES(?,?,?,?,?,?,?,?)",
                ("job_2", "{}", "{}", "requested", "standard", "customer_1", "fingerprint_2", "request-key-0001"),
            )

    def test_customer_entitlements_are_unique_and_auditable(self):
        self.db.execute("INSERT INTO builder_customers(id) VALUES('customer_1')")
        self.db.execute(
            "INSERT INTO topic_pdf_generation_jobs(id,request_json,plan_json,status,risk_level,request_fingerprint) VALUES('job_ent','{}','{}','approved','standard','fingerprint_ent')"
        )
        self.db.execute(
            "INSERT INTO topic_pdf_publications(id,job_id,slug,title,language,geography,version,storage_key,status) VALUES('pub_ent','job_ent','guide-test-12345678','Guide','English','International','1.0','private/guide.pdf','published')"
        )
        self.db.execute(
            "INSERT INTO topic_pdf_customer_entitlements(id,customer_id,publication_id,payment_provider,payment_reference,status,purchased_at) VALUES('ent_1','customer_1','pub_ent','ikhokha','ik_test_1','active','2026-11-27T00:00:00.000Z')"
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO topic_pdf_customer_entitlements(id,customer_id,publication_id,payment_provider,payment_reference,status,purchased_at) VALUES('ent_2','customer_1','pub_ent','ikhokha','ik_test_2','active','2026-11-27T00:00:00.000Z')"
            )
        self.db.execute("UPDATE topic_pdf_customer_entitlements SET status='refunded',revoked_at='2026-11-27T00:02:00.000Z' WHERE id='ent_1'")
        self.db.execute(
            "INSERT INTO topic_pdf_customer_entitlements(id,customer_id,publication_id,payment_provider,payment_reference,status,purchased_at) VALUES('ent_2','customer_1','pub_ent','ikhokha','ik_test_2','active','2026-11-27T00:03:00.000Z')"
        )
        self.db.execute(
            "INSERT INTO topic_pdf_download_events(id,entitlement_id,customer_id,publication_id,accessed_at) VALUES('dl_1','ent_1','customer_1','pub_ent','2026-11-27T00:01:00.000Z')"
        )
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM topic_pdf_download_events WHERE entitlement_id='ent_1'").fetchone()[0], 1)

    def test_audit_and_review_records_reference_jobs(self):
        self.db.execute(
            "INSERT INTO topic_pdf_generation_jobs(id,request_json,plan_json,status,risk_level,request_fingerprint) VALUES('job_3','{}','{}','quality_review','standard','fingerprint_3')"
        )
        self.db.execute(
            "INSERT INTO topic_pdf_generation_events(id,job_id,event_type,actor,detail_json) VALUES('event_3','job_3','draft.generated','worker','{}')"
        )
        self.db.execute(
            "INSERT INTO topic_pdf_review_decisions(id,job_id,reviewer_name,reviewer_role,decision,rights_reviewed,factual_review_passed,specialist_review_passed,editorial_approved,specialist_reviewer_name,specialist_credentials) VALUES('review_3','job_3','Editor','Publisher','approved',1,1,0,1,NULL,NULL)"
        )
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM topic_pdf_generation_events WHERE job_id='job_3'").fetchone()[0], 1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM topic_pdf_review_decisions WHERE job_id='job_3'").fetchone()[0], 1)


if __name__ == "__main__":
    unittest.main()
