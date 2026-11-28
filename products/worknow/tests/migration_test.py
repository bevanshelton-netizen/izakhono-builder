from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[3]
migration = ROOT / "migrations" / "0032_worknow_connector_core.sql"
audit_migration = ROOT / "migrations" / "0034_worknow_atomic_mutation_markers.sql"
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
db.executescript(migration.read_text(encoding="utf-8"))
db.executescript(audit_migration.read_text(encoding="utf-8"))

db.execute("INSERT INTO worknow_employers(id,tenant_id,legal_name,registration_number,country_code,verification_status,verified_by,verified_at) VALUES(?,?,?,?,?,?,?,?)",
           ("e1","t1","Example Pty Ltd","REG-1","ZA","verified","reviewer","2026-11-28T08:00:00Z"))
db.execute("INSERT INTO worknow_employer_memberships(id,tenant_id,employer_id,user_id,role) VALUES(?,?,?,?,?)",
           ("m1","t1","e1","user1","owner"))
db.execute("INSERT INTO worknow_vacancies(id,tenant_id,employer_id,title,description,country_code,status,created_by) VALUES(?,?,?,?,?,?,?,?)",
           ("v1","t1","e1","Analyst","Description","ZA","published","user1"))
db.execute("INSERT INTO worknow_applications(id,tenant_id,vacancy_id,employer_id,applicant_subject_id,direct_employer_consent,privacy_notice_version,consented_at,submitted_at) VALUES(?,?,?,?,?,?,?,?,?)",
           ("a1","t1","v1","e1","candidate1",1,"notice-v1","2026-11-28T08:01:00Z","2026-11-28T08:02:00Z"))
assert db.execute("SELECT count(*) FROM worknow_applications").fetchone()[0] == 1

# Cross-tenant references cannot be linked through composite foreign keys.
try:
    db.execute("INSERT INTO worknow_vacancies(id,tenant_id,employer_id,title,description,country_code,status,created_by) VALUES(?,?,?,?,?,?,?,?)",
               ("v2","tenant-other","e1","Bad tenant","Description","ZA","draft","user2"))
    raise AssertionError("cross-tenant employer reference unexpectedly accepted")
except sqlite3.IntegrityError:
    pass

# Consent is a database-level invariant.
try:
    db.execute("INSERT INTO worknow_applications(id,tenant_id,vacancy_id,employer_id,applicant_subject_id,direct_employer_consent,privacy_notice_version,consented_at,submitted_at) VALUES(?,?,?,?,?,?,?,?,?)",
               ("a2","t1","v1","e1","candidate2",0,"notice-v1","2026-11-28T08:01:00Z","2026-11-28T08:02:00Z"))
    raise AssertionError("application without direct-employer consent unexpectedly accepted")
except sqlite3.IntegrityError:
    pass

db.execute("INSERT INTO worknow_audit_events(id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id) VALUES(?,?,?,?,?,?,?,?,?)",
           ("audit1","t1","user1","vacancy.publish","vacancy","v1","success","2026-11-28T08:03:00Z","req1"))
try:
    db.execute("UPDATE worknow_audit_events SET action='tampered' WHERE id='audit1'")
    raise AssertionError("audit event update unexpectedly accepted")
except sqlite3.IntegrityError:
    pass
print("WORKNOW SQL migration: schema and safety constraints passed")


# A real state transition + conditional audit behave as one transaction batch.
db.execute("UPDATE worknow_applications SET status='employer_received',employer_received_at=? WHERE id=? AND status='submitted'",
           ("2026-11-28T08:04:00Z","a1"))
db.execute("""INSERT OR IGNORE INTO worknow_audit_events
  (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
  SELECT ?,?,?,?,?,?,'success',?,?,? WHERE changes()=1""",
  ("audit-submit-1","t1","candidate1","application.submit","application","a1","2026-11-28T08:04:00Z","submit-1","{}"))
assert db.execute("SELECT count(*) FROM worknow_audit_events WHERE request_id='submit-1' AND outcome='success'").fetchone()[0] == 1

# A replayed/no-op transition must not manufacture a second success audit.
db.execute("UPDATE worknow_applications SET status='employer_received',employer_received_at=? WHERE id=? AND status='submitted'",
           ("2026-11-28T08:05:00Z","a1"))
db.execute("""INSERT OR IGNORE INTO worknow_audit_events
  (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
  SELECT ?,?,?,?,?,?,'success',?,?,? WHERE changes()=1""",
  ("audit-submit-replay","t1","candidate1","application.submit","application","a1","2026-11-28T08:05:00Z","submit-replay","{}"))
assert db.execute("SELECT count(*) FROM worknow_audit_events WHERE request_id='submit-replay'").fetchone()[0] == 0

# Unique request/action index blocks duplicate audit events even if a caller retries.
try:
    db.execute("INSERT INTO worknow_audit_events(id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id) VALUES(?,?,?,?,?,?,?,?,?)",
      ("audit-submit-duplicate","t1","candidate1","application.submit","application","a1","success","2026-11-28T08:06:00Z","submit-1"))
    raise AssertionError("duplicate request/action audit unexpectedly accepted")
except sqlite3.IntegrityError:
    pass


# Candidate reads are subject-scoped across employer tenants; employer reads are tenant-scoped.
db.execute("INSERT INTO worknow_employers(id,tenant_id,legal_name,registration_number,country_code,verification_status) VALUES(?,?,?,?,?,?)",
           ("e2","t2","Other Employer","REG-2","ZA","verified"))
db.execute("INSERT INTO worknow_vacancies(id,tenant_id,employer_id,title,description,country_code,status,created_by) VALUES(?,?,?,?,?,?,?,?)",
           ("v2","t2","e2","Designer","Description","ZA","published","owner2"))
db.execute("INSERT INTO worknow_applications(id,tenant_id,vacancy_id,employer_id,applicant_subject_id,direct_employer_consent,privacy_notice_version,consented_at,submitted_at) VALUES(?,?,?,?,?,?,?,?,?)",
           ("a2","t2","v2","e2","candidate1",1,"notice-v1","2026-11-28T08:01:00Z","2026-11-28T08:02:00Z"))
candidate_rows = db.execute("SELECT id,tenant_id FROM worknow_applications WHERE id=? AND applicant_subject_id=?",
                             ("a2","candidate1")).fetchall()
assert candidate_rows == [("a2","t2")]
assert db.execute("SELECT id FROM worknow_applications WHERE id=? AND applicant_subject_id=?",
                  ("a2","candidate2")).fetchone() is None
assert db.execute("SELECT id FROM worknow_applications WHERE id=? AND tenant_id=?",
                  ("a2","t1")).fetchone() is None
assert db.execute("SELECT id FROM worknow_applications WHERE id=? AND tenant_id=?",
                  ("a2","t2")).fetchone() == ("a2",)


# Applicant withdrawal and its audit event are a single conditional transaction pair.
db.execute("UPDATE worknow_applications SET status='submitted' WHERE id='a2'")
db.execute("BEGIN")
db.execute("UPDATE worknow_applications SET status='withdrawn',withdrawn_at=? WHERE tenant_id=? AND id=? AND applicant_subject_id=? AND status IN ('submitted','employer_received')",
           ("2026-11-28T08:07:00Z","t2","a2","candidate1"))
db.execute("""INSERT OR IGNORE INTO worknow_audit_events
  (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
  SELECT ?,?,?,?,?,?,'success',?,?,? WHERE changes()=1""",
  ("audit-withdraw-a2","t2","candidate1","application.withdraw","application","a2","2026-11-28T08:07:00Z","withdraw-a2","{}"))
db.commit()
assert db.execute("SELECT status FROM worknow_applications WHERE id='a2' AND applicant_subject_id='candidate1'").fetchone() == ("withdrawn",)
assert db.execute("SELECT count(*) FROM worknow_audit_events WHERE request_id='withdraw-a2' AND action='application.withdraw' AND outcome='success'").fetchone()[0] == 1
# Repeated withdrawal cannot create a second success audit.
db.execute("BEGIN")
db.execute("UPDATE worknow_applications SET status='withdrawn',withdrawn_at=? WHERE tenant_id=? AND id=? AND applicant_subject_id=? AND status IN ('submitted','employer_received')",
           ("2026-11-28T08:08:00Z","t2","a2","candidate1"))
db.execute("""INSERT OR IGNORE INTO worknow_audit_events
  (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
  SELECT ?,?,?,?,?,?,'success',?,?,? WHERE changes()=1""",
  ("audit-withdraw-replay","t2","candidate1","application.withdraw","application","a2","2026-11-28T08:08:00Z","withdraw-replay","{}"))
db.commit()
assert db.execute("SELECT count(*) FROM worknow_audit_events WHERE request_id='withdraw-replay'").fetchone()[0] == 0
