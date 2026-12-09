import json
import sqlite3
import unittest
from provider_registry import (
    RegistryError, initialize, submit_registration, record_subject_review,
    evaluate_provider, activate_provider, record_evidence_scan
)

class ProviderRegistryTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        initialize(self.db)
        self.reg = {
            "schema_version": "1.0", "provider_id": "provider-0001",
            "applicant_type": "registered_business",
            "provider": {"legal_name": "Example Mobility", "contact_phone": "+27123456789",
                         "contact_email": "ops@example.test", "operating_areas": ["Johannesburg"]},
            "drivers": [{"driver_ref": "driver-0001", "identity_verification_ref": "id-ref-001",
                         "licence_verification_ref": "lic-ref-001", "contact_verified": True, "terms_accepted": True}],
            "vehicles": [{"vehicle_ref": "vehicle-0001", "registration_number": "ABC123GP",
                          "vin_ref": "vin-ref-001", "ownership_authority_ref": "owner-ref-001",
                          "licence_evidence_ref": "lic-ref-vehicle", "insurance_evidence_ref": "insurance-ref",
                          "inspection_ref": "inspection-ref", "seat_count": 4}],
            "service_offerings": ["standard"],
            "agreement": {"agreement_version": "1.0", "accepted": True},
            "submitted_at": "2026-12-09T12:00:00Z"
        }
        submit_registration(self.db, "iza-ride", self.reg, "nav-intake", "2026-12-09T12:00:00Z")

    def test_new_registration_is_submitted_not_active(self):
        row = self.db.execute("SELECT status FROM nav_providers").fetchone()
        self.assertEqual(row[0], "SUBMITTED")
        result = evaluate_provider(self.db, "iza-ride", "provider-0001", "2026-12-09T12:01:00Z")
        self.assertFalse(result["eligible"])
        self.assertEqual(result["decision"], "SAFE_HOLD")

    def test_requested_service_category_must_be_registered(self):
        result = evaluate_provider(self.db, "iza-ride", "provider-0001",
                                   "2026-12-09T12:01:00Z", service_category="executive")
        self.assertIn("service_category_not_offered", result["reasons"])
        with self.assertRaises(RegistryError):
            evaluate_provider(self.db, "iza-ride", "provider-0001",
                              "2026-12-09T12:01:00Z", service_category="unlisted")

    def test_raw_identity_and_document_content_rejected(self):
        bad = dict(self.reg)
        bad["provider"] = dict(self.reg["provider"], id_number="123456789")
        bad["provider_id"] = "provider-0002"
        with self.assertRaises(RegistryError):
            submit_registration(self.db, "iza-ride", bad, "nav-intake", "2026-12-09T12:00:00Z")

    def test_entity_isolation(self):
        with self.assertRaises(RegistryError):
            evaluate_provider(self.db, "another-entity", "provider-0001")

    def test_unknown_driver_cannot_be_reviewed(self):
        with self.assertRaises(RegistryError):
            record_subject_review(self.db, "iza-ride", "provider-0001", "driver", "driver-9999",
                                  {"identity_verified": True, "licence_verified": True, "terms_accepted": True},
                                  "reviewer-1", expires_at="2027-12-31T00:00:00Z", now="2026-12-09T12:02:00Z")

    def mark_all_evidence_clean(self, status="CLEAN"):
        refs = self.db.execute("SELECT evidence_ref FROM nav_provider_evidence").fetchall()
        for (ref,) in refs:
            record_evidence_scan(self.db, "iza-ride", "provider-0001", ref,
                                 "a" * 64, status, "scanner-1",
                                 "2026-12-09T12:02:00Z")

    def test_evidence_must_be_scanned_clean_before_dispatch_eligibility(self):
        result = evaluate_provider(self.db, "iza-ride", "provider-0001", "2026-12-09T12:01:00Z")
        self.assertFalse(result["eligible"])
        self.assertTrue(any("scan_not_clean" in reason for reason in result["reasons"]))
        with self.assertRaises(RegistryError):
            record_evidence_scan(self.db, "iza-ride", "provider-0001", "foreign-ref-001",
                                 "a" * 64, "CLEAN", "scanner-1", "2026-12-09T12:02:00Z")
        self.mark_all_evidence_clean("INFECTED")
        result = evaluate_provider(self.db, "iza-ride", "provider-0001", "2026-12-09T12:03:00Z")
        self.assertFalse(result["eligible"])

    def test_expired_scan_blocks_dispatch_eligibility(self):
        self.mark_all_evidence_clean()
        # The scan result was clean, but it is older than the 24-hour validity window.
        self.db.execute(
            "UPDATE nav_provider_evidence SET scanned_at=?",
            ("2026-12-08T11:59:00+00:00",)
        )
        result = evaluate_provider(self.db, "iza-ride", "provider-0001", "2026-12-09T12:00:00Z")
        self.assertFalse(result["eligible"])
        self.assertTrue(any("scan_expired" in reason for reason in result["reasons"]))

    def test_future_dated_scan_blocks_dispatch_eligibility(self):
        self.mark_all_evidence_clean()
        self.db.execute(
            "UPDATE nav_provider_evidence SET scanned_at=?",
            ("2026-12-09T12:10:01+00:00",)
        )
        result = evaluate_provider(self.db, "iza-ride", "provider-0001", "2026-12-09T12:00:00Z")
        self.assertFalse(result["eligible"])
        self.assertTrue(any("scan_timestamp_in_future" in reason for reason in result["reasons"]))

    def test_evidence_reference_cannot_be_rebound_to_another_file_hash(self):
        self.mark_all_evidence_clean()
        with self.assertRaises(RegistryError):
            record_evidence_scan(self.db, "iza-ride", "provider-0001", "id-ref-001",
                                 "b" * 64, "CLEAN", "scanner-1",
                                 "2026-12-09T12:03:00Z")

    def test_activation_requires_all_subject_checks(self):
        self.mark_all_evidence_clean()
        record_subject_review(self.db, "iza-ride", "provider-0001", "provider", "provider-0001",
                              {"identity_or_entity_verified": True, "contact_verified": True,
                               "agreement_current": True, "nav_credentials_current": True},
                              "reviewer-1", expires_at="2027-12-09T12:00:00Z", now="2026-12-09T12:02:00Z")
        record_subject_review(self.db, "iza-ride", "provider-0001", "driver", "driver-0001",
                              {"identity_verified": True, "licence_verified": True, "terms_accepted": True},
                              "reviewer-1", expires_at="2027-12-09T12:00:00Z", now="2026-12-09T12:02:00Z")
        record_subject_review(self.db, "iza-ride", "provider-0001", "vehicle", "vehicle-0001",
                              {"ownership_authority_verified": True, "vehicle_licence_current": True,
                               "insurance_current_and_service_appropriate": True, "inspection_passed": True,
                               "vehicle_identity_matches": True},
                              "reviewer-1", expires_at="2027-12-31T00:00:00Z", now="2026-12-09T12:02:00Z")
        # A reviewer approval is not enough: every registered document must
        # have a recorded clean malware scan before provider activation.
        evidence = self.db.execute(
            "SELECT evidence_ref FROM nav_provider_evidence WHERE entity_id=? AND provider_id=?",
            ("iza-ride", "provider-0001")
        ).fetchall()
        for (evidence_ref,) in evidence:
            record_evidence_scan(
                self.db, "iza-ride", "provider-0001", evidence_ref,
                "a" * 64, "CLEAN", "scanner-test",
                now="2026-12-09T12:02:30Z"
            )
        result = activate_provider(self.db, "iza-ride", "provider-0001", "reviewer-1", "2026-12-09T12:03:00Z")
        self.assertTrue(result["activated"])
        self.assertEqual(self.db.execute("SELECT status FROM nav_providers").fetchone()[0], "ACTIVE")

    def test_expired_review_blocks_activation(self):
        record_subject_review(self.db, "iza-ride", "provider-0001", "provider", "provider-0001",
                              {"identity_or_entity_verified": True, "contact_verified": True,
                               "agreement_current": True, "nav_credentials_current": True},
                              "reviewer-1", expires_at="2026-12-08T00:00:00Z", now="2026-12-09T12:02:00Z")
        result = activate_provider(self.db, "iza-ride", "provider-0001", "reviewer-1", "2026-12-09T12:03:00Z")
        self.assertFalse(result["activated"])
        self.assertIn("review_expired", " ".join(result["reasons"]))

    def test_review_audit_is_append_only(self):
        record_subject_review(self.db, "iza-ride", "provider-0001", "provider", "provider-0001",
                              {"identity_or_entity_verified": False}, "reviewer-1",
                              now="2026-12-09T12:02:00Z")
        with self.assertRaises(sqlite3.DatabaseError):
            self.db.execute("UPDATE nav_provider_audit SET action='tampered'")

if __name__ == "__main__":
    unittest.main()
