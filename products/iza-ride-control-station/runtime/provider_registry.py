"""Entity-scoped NAV provider registry persistence and fail-closed review logic.

This is a data/domain layer only. HTTP authentication, evidence-vault storage,
document verification, and NAV dispatch integration are separate production gates.
Only evidence references and reviewer outcomes are stored; never raw identity files.
"""
import json
import re
import sqlite3
from datetime import datetime, timezone

ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,160}$")
PROVIDER_CHECKS = {
    "identity_or_entity_verified", "contact_verified",
    "agreement_current", "nav_credentials_current"
}
DRIVER_CHECKS = {"identity_verified", "licence_verified", "terms_accepted"}
VEHICLE_CHECKS = {
    "ownership_authority_verified", "vehicle_licence_current",
    "insurance_current_and_service_appropriate", "inspection_passed",
    "vehicle_identity_matches"
}
CATEGORY_CHECKS = {
    "standard": set(),
    "executive": {"executive_category_passed"},
    "shared": {"shared_capacity_verified"},
    "access": {"accessibility_configuration_verified", "accessibility_training_verified"},
    "airport": {"airport_authority_verified", "luggage_capacity_verified"},
    "business": {"business_service_terms_accepted"},
}
NON_DISPATCHABLE = {"DRAFT", "SUBMITTED", "UNDER_REVIEW", "INSPECTION_REQUIRED",
                    "SUSPENDED", "REJECTED", "EXPIRED"}
SCAN_MAX_AGE_SECONDS = 24 * 60 * 60
SCAN_FUTURE_SKEW_SECONDS = 5 * 60

class RegistryError(ValueError):
    pass

def _id(value, label):
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise RegistryError(f"{label} must be a valid identifier")
    return value

def _now(value=None):
    if value is None:
        return datetime.now(timezone.utc).isoformat()
    if not isinstance(value, str) or not value:
        raise RegistryError("timestamp must be an ISO-8601 string")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise RegistryError("timestamp must be valid ISO-8601") from exc
    if parsed.tzinfo is None:
        raise RegistryError("timestamp must include a timezone")
    return parsed.astimezone(timezone.utc).isoformat()

def initialize(conn):
    conn.executescript("""
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS nav_providers (
      entity_id TEXT NOT NULL, provider_id TEXT NOT NULL,
      applicant_type TEXT NOT NULL, status TEXT NOT NULL,
      registration_json TEXT NOT NULL, submitted_by TEXT NOT NULL,
      submitted_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY(entity_id, provider_id)
    );
    CREATE TABLE IF NOT EXISTS nav_provider_subject_reviews (
      entity_id TEXT NOT NULL, provider_id TEXT NOT NULL,
      subject_type TEXT NOT NULL, subject_ref TEXT NOT NULL,
      checks_json TEXT NOT NULL, review_status TEXT NOT NULL,
      reviewed_by TEXT NOT NULL, reviewed_at TEXT NOT NULL,
      expires_at TEXT, reason_code TEXT,
      PRIMARY KEY(entity_id, provider_id, subject_type, subject_ref),
      FOREIGN KEY(entity_id, provider_id)
        REFERENCES nav_providers(entity_id, provider_id)
    );
    CREATE TABLE IF NOT EXISTS nav_provider_evidence (
      entity_id TEXT NOT NULL, provider_id TEXT NOT NULL, evidence_ref TEXT NOT NULL,
      subject_type TEXT NOT NULL, subject_ref TEXT NOT NULL, evidence_type TEXT NOT NULL,
      sha256 TEXT, scan_status TEXT NOT NULL DEFAULT 'PENDING',
      scanned_by TEXT, scanned_at TEXT,
      PRIMARY KEY(entity_id, provider_id, evidence_ref),
      FOREIGN KEY(entity_id, provider_id)
        REFERENCES nav_providers(entity_id, provider_id)
    );
    CREATE TABLE IF NOT EXISTS nav_provider_audit (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_id TEXT NOT NULL, provider_id TEXT NOT NULL,
      actor_ref TEXT NOT NULL, action TEXT NOT NULL,
      details_json TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS nav_provider_audit_no_update
      BEFORE UPDATE ON nav_provider_audit
      BEGIN SELECT RAISE(ABORT, 'provider audit is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS nav_provider_audit_no_delete
      BEFORE DELETE ON nav_provider_audit
      BEGIN SELECT RAISE(ABORT, 'provider audit is append-only'); END;
    """)

def _audit(conn, entity, provider, actor, action, details, at):
    conn.execute(
        "INSERT INTO nav_provider_audit(entity_id,provider_id,actor_ref,action,details_json,created_at) VALUES(?,?,?,?,?,?)",
        (entity, provider, actor, action, json.dumps(details, sort_keys=True, separators=(",", ":")), at)
    )

def _only_keys(value, allowed, label):
    if not isinstance(value, dict) or set(value) - set(allowed):
        raise RegistryError(f"{label} contains unsupported fields")

def _validate_registration(reg):
    if not isinstance(reg, dict) or reg.get("schema_version") != "1.0":
        raise RegistryError("registration schema_version 1.0 is required")
    _only_keys(reg, {"schema_version", "provider_id", "applicant_type", "provider", "drivers", "vehicles", "service_offerings", "agreement", "submitted_at"}, "registration")
    provider_id = _id(reg.get("provider_id"), "provider_id")
    if len(provider_id) < 8:
        raise RegistryError("provider_id must be at least 8 characters")
    applicant = reg.get("applicant_type")
    if applicant not in {"individual_operator", "registered_business", "fleet_operator", "specialist_transport_provider"}:
        raise RegistryError("unsupported applicant_type")
    provider = reg.get("provider")
    _only_keys(provider, {"legal_name", "trading_name", "registration_number", "authorised_representative", "contact_phone", "contact_email", "operations_contact", "operating_areas", "payout_verification_ref"}, "provider")
    if not isinstance(provider, dict) or not isinstance(provider.get("legal_name"), str) or len(provider["legal_name"].strip()) < 2:
        raise RegistryError("provider legal_name is required")
    if not isinstance(provider.get("contact_phone"), str) or len(provider["contact_phone"]) < 7:
        raise RegistryError("provider contact_phone is required")
    if not isinstance(provider.get("contact_email"), str) or "@" not in provider["contact_email"]:
        raise RegistryError("provider contact_email is required")
    areas = provider.get("operating_areas")
    if not isinstance(areas, list) or not areas or any(not isinstance(x, str) or len(x.strip()) < 2 for x in areas):
        raise RegistryError("at least one operating area is required")
    drivers, vehicles = reg.get("drivers"), reg.get("vehicles")
    if not isinstance(drivers, list) or not drivers or not isinstance(vehicles, list) or not vehicles:
        raise RegistryError("at least one driver and one vehicle are required")
    for driver in drivers:
        _only_keys(driver, {"driver_ref", "identity_verification_ref", "licence_verification_ref", "professional_authorisation_ref", "background_check_ref", "contact_verified", "terms_accepted"}, "driver")
        _id(driver.get("driver_ref"), "driver_ref")
        if len(driver["driver_ref"]) < 8:
            raise RegistryError("driver_ref must be at least 8 characters")
        if type(driver.get("contact_verified")) is not bool or type(driver.get("terms_accepted")) is not bool:
            raise RegistryError("driver contact_verified and terms_accepted boolean declarations are required")
        for key in ("identity_verification_ref", "licence_verification_ref"):
            if not isinstance(driver.get(key), str) or len(driver[key]) < 4:
                raise RegistryError(f"{key} evidence reference is required")
    for vehicle in vehicles:
        _only_keys(vehicle, {"vehicle_ref", "registration_number", "vin_ref", "make", "model", "year", "vehicle_class", "ownership_authority_ref", "licence_evidence_ref", "roadworthy_evidence_ref", "insurance_evidence_ref", "operating_authority_ref", "seat_count", "inspection_ref", "radio_phone_optional_test_ref"}, "vehicle")
        _id(vehicle.get("vehicle_ref"), "vehicle_ref")
        if len(vehicle["vehicle_ref"]) < 8:
            raise RegistryError("vehicle_ref must be at least 8 characters")
        for key in ("registration_number", "vin_ref", "ownership_authority_ref",
                    "licence_evidence_ref", "insurance_evidence_ref", "inspection_ref"):
            if not isinstance(vehicle.get(key), str) or len(vehicle[key]) < 2:
                raise RegistryError(f"{key} evidence reference is required")
    _only_keys(reg.get("agreement"), {"agreement_version", "accepted", "accepted_at"}, "agreement")
    offerings = reg.get("service_offerings")
    if not isinstance(offerings, list) or not offerings or any(not isinstance(x, str) or x not in CATEGORY_CHECKS for x in offerings) or len(set(offerings)) != len(offerings):
        raise RegistryError("valid service_offerings are required")
    agreement = reg.get("agreement")
    if not isinstance(agreement, dict) or agreement.get("accepted") is not True or not agreement.get("agreement_version"):
        raise RegistryError("current agreement acceptance is required")
    if not isinstance(reg.get("submitted_at"), str):
        raise RegistryError("submitted_at is required")
    # The registry accepts evidence references, not raw documents or identity numbers.
    forbidden = {"id_number", "identity_number", "passport_number", "bank_account",
                 "document_base64", "file_content", "raw_document"}
    def scan(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key.lower() in forbidden:
                    raise RegistryError("raw identity, banking, or document content is not accepted")
                scan(child)
        elif isinstance(value, list):
            for child in value:
                scan(child)
    scan(reg)
    return provider_id, applicant

def submit_registration(conn, entity_id, registration, submitted_by, now=None):
    entity = _id(entity_id, "entity_id")
    actor = _id(submitted_by, "submitted_by")
    provider_id, applicant = _validate_registration(registration)
    at = _now(now or registration.get("submitted_at"))
    payload = json.dumps(registration, sort_keys=True, separators=(",", ":"))
    try:
        conn.execute(
            "INSERT INTO nav_providers(entity_id,provider_id,applicant_type,status,registration_json,submitted_by,submitted_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
            (entity, provider_id, applicant, "SUBMITTED", payload, actor, at, at)
        )
    except sqlite3.IntegrityError as exc:
        raise RegistryError("provider registration already exists for this entity") from exc
    evidence = []
    for driver in registration["drivers"]:
        for field, evidence_type in (("identity_verification_ref", "identity"), ("licence_verification_ref", "driving_licence"),
                                     ("professional_authorisation_ref", "professional_authorisation"), ("background_check_ref", "background_check")):
            if driver.get(field):
                evidence.append((driver[field], "driver", driver["driver_ref"], evidence_type))
    for vehicle in registration["vehicles"]:
        for field, evidence_type in (("ownership_authority_ref", "ownership_authority"), ("licence_evidence_ref", "vehicle_licence"),
                                     ("roadworthy_evidence_ref", "roadworthy"), ("insurance_evidence_ref", "insurance"),
                                     ("operating_authority_ref", "operating_authority"), ("inspection_ref", "inspection")):
            if vehicle.get(field):
                evidence.append((vehicle[field], "vehicle", vehicle["vehicle_ref"], evidence_type))
    for evidence_ref, subject_type, subject_ref, evidence_type in evidence:
        conn.execute(
            "INSERT INTO nav_provider_evidence(entity_id,provider_id,evidence_ref,subject_type,subject_ref,evidence_type) VALUES(?,?,?,?,?,?)",
            (entity, provider_id, _id(evidence_ref, "evidence_ref"), subject_type, subject_ref, evidence_type)
        )
    _audit(conn, entity, provider_id, actor, "PROVIDER_REGISTRATION_SUBMITTED",
           {"status": "SUBMITTED", "service_offerings": registration["service_offerings"],
            "evidence_references_registered": len(evidence)}, at)
    return {"entity_id": entity, "provider_id": provider_id, "status": "SUBMITTED",
            "evidence_references_registered": len(evidence)}

def _subject_checks(subject_type):
    if subject_type == "provider": return PROVIDER_CHECKS
    if subject_type == "driver": return DRIVER_CHECKS
    if subject_type == "vehicle": return VEHICLE_CHECKS
    raise RegistryError("subject_type must be provider, driver, or vehicle")

def _subject_exists(registration, subject_type, subject_ref, provider_id):
    if subject_type == "provider": return subject_ref == provider_id
    key = "drivers" if subject_type == "driver" else "vehicles"
    ref_key = "driver_ref" if subject_type == "driver" else "vehicle_ref"
    return any(item.get(ref_key) == subject_ref for item in registration.get(key, []))

def record_subject_review(conn, entity_id, provider_id, subject_type, subject_ref,
                          checks, reviewer_ref, expires_at=None, reason_code=None, now=None):
    entity, provider = _id(entity_id, "entity_id"), _id(provider_id, "provider_id")
    reviewer, subject = _id(reviewer_ref, "reviewer_ref"), _id(subject_ref, "subject_ref")
    required = _subject_checks(subject_type)
    if not isinstance(checks, dict) or set(checks) - (required | set(CATEGORY_CHECKS["executive"] | CATEGORY_CHECKS["shared"] | CATEGORY_CHECKS["access"] | CATEGORY_CHECKS["airport"] | CATEGORY_CHECKS["business"])):
        raise RegistryError("review contains unsupported check keys")
    if any(type(value) is not bool for value in checks.values()):
        raise RegistryError("review check outcomes must be boolean")
    at = _now(now)
    expiry = _now(expires_at) if expires_at else None
    row = conn.execute("SELECT registration_json,status FROM nav_providers WHERE entity_id=? AND provider_id=?", (entity, provider)).fetchone()
    if not row:
        raise RegistryError("provider not found within entity")
    if row[1] in {"SUSPENDED", "REJECTED", "EXPIRED"}:
        raise RegistryError("provider status does not permit review")
    registration = json.loads(row[0])
    if not _subject_exists(registration, subject_type, subject, provider):
        raise RegistryError("subject does not belong to this provider")
    review_status = "VERIFIED" if all(checks.get(key) is True for key in required) else "INCOMPLETE"
    conn.execute(
        """INSERT INTO nav_provider_subject_reviews
        (entity_id,provider_id,subject_type,subject_ref,checks_json,review_status,reviewed_by,reviewed_at,expires_at,reason_code)
        VALUES(?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(entity_id,provider_id,subject_type,subject_ref) DO UPDATE SET
        checks_json=excluded.checks_json,review_status=excluded.review_status,
        reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,
        expires_at=excluded.expires_at,reason_code=excluded.reason_code""",
        (entity, provider, subject_type, subject, json.dumps(checks, sort_keys=True), review_status,
         reviewer, at, expiry, reason_code)
    )
    conn.execute("UPDATE nav_providers SET status='UNDER_REVIEW',updated_at=? WHERE entity_id=? AND provider_id=?",
                 (at, entity, provider))
    _audit(conn, entity, provider, reviewer, "PROVIDER_SUBJECT_REVIEW_RECORDED",
           {"subject_type": subject_type, "subject_ref": subject, "review_status": review_status,
            "checks": checks, "expires_at": expiry, "reason_code": reason_code}, at)
    return {"review_status": review_status, "subject_type": subject_type, "subject_ref": subject}

def record_evidence_scan(conn, entity_id, provider_id, evidence_ref, sha256, status,
                         scanner_ref, now=None):
    entity, provider = _id(entity_id, "entity_id"), _id(provider_id, "provider_id")
    ref, scanner = _id(evidence_ref, "evidence_ref"), _id(scanner_ref, "scanner_ref")
    if not isinstance(sha256, str) or not re.fullmatch(r"[0-9a-f]{64}", sha256):
        raise RegistryError("sha256 must be a lowercase SHA-256 hex digest")
    if status not in {"CLEAN", "INFECTED", "ERROR"}:
        raise RegistryError("scan status must be CLEAN, INFECTED, or ERROR")
    at = _now(now)
    row = conn.execute(
        "SELECT scan_status,sha256 FROM nav_provider_evidence WHERE entity_id=? AND provider_id=? AND evidence_ref=?",
        (entity, provider, ref)
    ).fetchone()
    if not row:
        raise RegistryError("evidence reference is not registered to this provider")
    if row[1] is not None and row[1] != sha256:
        raise RegistryError("evidence hash changed; submit a new evidence reference")
    conn.execute(
        """UPDATE nav_provider_evidence SET sha256=?,scan_status=?,scanned_by=?,scanned_at=?
        WHERE entity_id=? AND provider_id=? AND evidence_ref=?""",
        (sha256, status, scanner, at, entity, provider, ref)
    )
    _audit(conn, entity, provider, scanner, "PROVIDER_EVIDENCE_SCAN_RECORDED",
           {"evidence_ref": ref, "sha256": sha256, "scan_status": status}, at)
    return {"evidence_ref": ref, "scan_status": status, "scanned_at": at}


def evaluate_provider(conn, entity_id, provider_id, now=None, service_category=None):
    entity, provider = _id(entity_id, "entity_id"), _id(provider_id, "provider_id")
    at = datetime.fromisoformat(_now(now).replace("Z", "+00:00"))
    row = conn.execute("SELECT registration_json,status FROM nav_providers WHERE entity_id=? AND provider_id=?",
                       (entity, provider)).fetchone()
    if not row:
        raise RegistryError("provider not found within entity")
    registration, status = json.loads(row[0]), row[1]
    reasons = []
    reviews = conn.execute(
        "SELECT subject_type,subject_ref,checks_json,review_status,expires_at FROM nav_provider_subject_reviews WHERE entity_id=? AND provider_id=?",
        (entity, provider)
    ).fetchall()
    indexed = {(r[0], r[1]): r for r in reviews}
    subjects = [("provider", provider, PROVIDER_CHECKS)]
    subjects += [("driver", d["driver_ref"], DRIVER_CHECKS) for d in registration["drivers"]]
    subjects += [("vehicle", v["vehicle_ref"], VEHICLE_CHECKS) for v in registration["vehicles"]]
    if service_category is not None:
        if service_category not in CATEGORY_CHECKS:
            raise RegistryError("unsupported service_category")
        if service_category not in registration["service_offerings"]:
            reasons.append("service_category_not_offered")
            required_categories = set()
        else:
            required_categories = CATEGORY_CHECKS[service_category]
    else:
        required_categories = set().union(*(CATEGORY_CHECKS[c] for c in registration["service_offerings"]))
    for subject_type, subject_ref, required in subjects:
        review = indexed.get((subject_type, subject_ref))
        if not review:
            reasons.append(f"{subject_type}:{subject_ref}:review_missing")
            continue
        checks = json.loads(review[2])
        if review[3] != "VERIFIED":
            reasons.append(f"{subject_type}:{subject_ref}:review_incomplete")
        if not review[4]:
            reasons.append(f"{subject_type}:{subject_ref}:review_expiry_missing")
        else:
            expiry = datetime.fromisoformat(review[4].replace("Z", "+00:00"))
            if expiry <= at: reasons.append(f"{subject_type}:{subject_ref}:review_expired")
        for key in required:
            if checks.get(key) is not True:
                reasons.append(f"{subject_type}:{subject_ref}:{key}_missing")
        if subject_type == "vehicle":
            for key in required_categories:
                if checks.get(key) is not True:
                    reasons.append(f"vehicle:{subject_ref}:{key}_missing")
    for evidence_ref, scan_status, digest, scanned_at in conn.execute(
        "SELECT evidence_ref,scan_status,sha256,scanned_at FROM nav_provider_evidence WHERE entity_id=? AND provider_id=?",
        (entity, provider)
    ).fetchall():
        if scan_status != "CLEAN" or not digest:
            reasons.append(f"evidence:{evidence_ref}:scan_not_clean")
            continue
        if not scanned_at:
            reasons.append(f"evidence:{evidence_ref}:scan_timestamp_missing")
            continue
        try:
            scan_time = datetime.fromisoformat(scanned_at.replace("Z", "+00:00"))
            age_seconds = (at - scan_time).total_seconds()
            if age_seconds > SCAN_MAX_AGE_SECONDS:
                reasons.append(f"evidence:{evidence_ref}:scan_expired")
            elif age_seconds < -SCAN_FUTURE_SKEW_SECONDS:
                reasons.append(f"evidence:{evidence_ref}:scan_timestamp_in_future")
        except (TypeError, ValueError):
            reasons.append(f"evidence:{evidence_ref}:scan_timestamp_invalid")
    if registration["agreement"].get("accepted") is not True:
        reasons.append("agreement_not_accepted")
    if status in {"SUSPENDED", "REJECTED", "EXPIRED"}:
        reasons.append("provider_status_not_dispatchable")
    return {"eligible": not reasons, "decision": "ELIGIBLE" if not reasons else "SAFE_HOLD",
            "provider_status": status, "reasons": sorted(set(reasons)),
            "policy_version": "nav-provider-registry-1.0"}

def activate_provider(conn, entity_id, provider_id, reviewer_ref, now=None):
    entity, provider = _id(entity_id, "entity_id"), _id(provider_id, "provider_id")
    reviewer, at = _id(reviewer_ref, "reviewer_ref"), _now(now)
    result = evaluate_provider(conn, entity, provider, at)
    if not result["eligible"]:
        _audit(conn, entity, provider, reviewer, "PROVIDER_ACTIVATION_HELD",
               {"reasons": result["reasons"]}, at)
        return {"activated": False, **result}
    conn.execute("UPDATE nav_providers SET status='ACTIVE',updated_at=? WHERE entity_id=? AND provider_id=?",
                 (at, entity, provider))
    _audit(conn, entity, provider, reviewer, "PROVIDER_ACTIVATED",
           {"policy_version": result["policy_version"]}, at)
    return {"activated": True, "eligible": True, "decision": "ELIGIBLE",
            "provider_status": "ACTIVE", "reasons": [], "policy_version": result["policy_version"]}
