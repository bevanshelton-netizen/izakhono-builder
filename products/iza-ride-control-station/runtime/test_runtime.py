import json,os,socket,tempfile,time,unittest
from pathlib import Path
from threading import Thread
from http.server import ThreadingHTTPServer
from urllib.request import Request,urlopen
from urllib.error import HTTPError
import server
class FakeSocket:
 def __init__(self): self.data=b''; self.closed=False
 def sendall(self,data): self.data+=data
 def shutdown(self,how): self.closed=True
 def close(self): self.closed=True
class RuntimeTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.tmp=tempfile.TemporaryDirectory(); server.DB_PATH=Path(cls.tmp.name)/"runtime.db"; server.ROLE_SECRETS={"ingress":"ingress-test-secret-"*3,"policy":"policy-test-secret-"*3,"worker":"worker-test-secret-"*3,"registry":"registry-test-secret-"*3,"reviewer":"reviewer-test-secret-"*3,"dispatch":"dispatch-test-secret-"*3,"scanner":"scanner-test-secret-"*3}; server.WORKER_ID="worker-1"; server.REGISTRY_ID="nav-intake"; server.REVIEWER_ID="reviewer-1"; server.SCANNER_ID="scanner-1"; server.initialize()
  cls.httpd=ThreadingHTTPServer(("127.0.0.1",0),server.Handler); cls.thread=Thread(target=cls.httpd.serve_forever,daemon=True); cls.thread.start(); cls.base=f"http://127.0.0.1:{cls.httpd.server_address[1]}"
 @classmethod
 def tearDownClass(cls):
  cls.httpd.shutdown(); cls.httpd.server_close(); cls.tmp.cleanup()
 def request(self,path,payload,nonce=None,bad=False,content_type="application/json",role_override=None):
  raw=json.dumps(payload,separators=(",",":")).encode(); stamp=str(int(time.time())); nonce=nonce or "nonce-"+str(time.time_ns())
  role=("ingress" if path=="/v1/events" else "policy" if path.endswith("/decision") else "registry" if path in ("/v1/providers/registration","/v1/assignments") else "reviewer" if "/reviews/" in path or path.endswith("/activate") or (path.startswith("/v1/assignments/") and (path.endswith("/review") or path.endswith("/suspend"))) else "dispatch" if path.endswith("/eligibility") or path=="/v1/assignments/verify" else "scanner" if "/evidence/" in path and path.endswith("/scan-result") else "worker")
  if role_override: role=role_override
  sig=server.canonical_signature(server.ROLE_SECRETS[role],stamp,nonce,"POST",path,raw)
  if bad: sig="0"*64
  req=Request(self.base+path,data=raw,method="POST",headers={"Content-Type":content_type,"X-IZAKHONO-Timestamp":stamp,"X-IZAKHONO-Nonce":nonce,"X-IZAKHONO-Signature":sig,"X-IZAKHONO-Client":role})
  try:
   with urlopen(req,timeout=5) as r: return r.status,json.loads(r.read())
  except HTTPError as e: return e.code,json.loads(e.read())
 def raw_request(self,path,raw):
  stamp=str(int(time.time())); nonce="raw-"+str(time.time_ns()); role="ingress"
  sig=server.canonical_signature(server.ROLE_SECRETS[role],stamp,nonce,"POST",path,raw)
  req=Request(self.base+path,data=raw,method="POST",headers={"Content-Type":"application/json","X-IZAKHONO-Timestamp":stamp,"X-IZAKHONO-Nonce":nonce,"X-IZAKHONO-Signature":sig,"X-IZAKHONO-Client":role})
  try:
   with urlopen(req,timeout=5) as r: return r.status,json.loads(r.read())
  except HTTPError as e: return e.code,json.loads(e.read())
 def event(self,eid):
  return {"entity_id":"iza-ride","event_id":eid,"event_type":"routine_support_request","occurred_at":"2026-12-09T12:00:00Z","payload":{}}
 def raw_http(self,headers,body,path="/v1/events"):
  payload=body if isinstance(body,bytes) else json.dumps(body,separators=(",",":")).encode()
  request=("POST "+path+" HTTP/1.1\\r\\nHost: 127.0.0.1\\r\\n"+"\\r\\n".join(headers)+"\\r\\nContent-Length: "+str(len(payload))+"\\r\\nConnection: close\\r\\n\\r\\n").encode()+payload
  with socket.create_connection(("127.0.0.1",self.httpd.server_address[1]),timeout=5) as conn:
   conn.sendall(request); conn.shutdown(socket.SHUT_WR); chunks=[]
   while True:
    part=conn.recv(4096)
    if not part: break
    chunks.append(part)
  return b"".join(chunks).split(b"\\r\\n",1)[0]
 def test_runtime_bounds_concurrent_http_requests(self):
  httpd=server.BoundedThreadingHTTPServer(("127.0.0.1",0),server.Handler)
  request=FakeSocket()
  try:
   for _ in range(server.MAX_CONCURRENT_REQUESTS):
    self.assertTrue(httpd._request_slots.acquire(blocking=False))
   httpd.process_request(request,("127.0.0.1",12345))
   self.assertIn(b"503 Service Unavailable",request.data)
   self.assertIn(b"Retry-After: 5",request.data)
   self.assertTrue(request.closed)
  finally:
   for _ in range(server.MAX_CONCURRENT_REQUESTS):
    httpd._request_slots.release()
   httpd.server_close()
 def test_handler_applies_idle_socket_timeout(self):
  left,right=socket.socketpair()
  try:
   handler=server.Handler.__new__(server.Handler); handler.request=left; handler.setup()
   self.assertEqual(left.gettimeout(),server.REQUEST_SOCKET_TIMEOUT_SECONDS)
   handler.rfile.close(); handler.wfile.close()
  finally:
   left.close(); right.close()

 def test_http_rejects_duplicate_content_type_headers(self):
  body=self.event("evt-duplicate-content-type"); stamp=str(int(time.time())); nonce="dup-content-"+str(time.time_ns()); raw=json.dumps(body,separators=(",",":")).encode(); sig=server.canonical_signature(server.ROLE_SECRETS["ingress"],stamp,nonce,"POST","/v1/events",raw)
  status=self.raw_http(["Content-Type: application/json","Content-Type: text/plain","X-IZAKHONO-Client: ingress","X-IZAKHONO-Timestamp: "+stamp,"X-IZAKHONO-Nonce: "+nonce,"X-IZAKHONO-Signature: "+sig],raw)
  self.assertIn(b"400",status)
 def test_http_rejects_duplicate_authentication_nonce_headers(self):
  body=self.event("evt-duplicate-auth-nonce"); stamp=str(int(time.time())); nonce="dup-auth-"+str(time.time_ns()); raw=json.dumps(body,separators=(",",":")).encode(); sig=server.canonical_signature(server.ROLE_SECRETS["ingress"],stamp,nonce,"POST","/v1/events",raw)
  status=self.raw_http(["Content-Type: application/json","X-IZAKHONO-Client: ingress","X-IZAKHONO-Timestamp: "+stamp,"X-IZAKHONO-Nonce: "+nonce,"X-IZAKHONO-Nonce: "+nonce,"X-IZAKHONO-Signature: "+sig],raw)
  self.assertIn(b"401",status)
 def test_exactly_one_header_rejects_missing_and_duplicate_values(self):
  from email.message import Message
  headers=Message()
  self.assertIsNone(server.exactly_one_header(headers,"X-IZAKHONO-Nonce"))
  headers.add_header("X-IZAKHONO-Nonce","first")
  self.assertEqual(server.exactly_one_header(headers,"X-IZAKHONO-Nonce"),"first")
  headers.add_header("X-IZAKHONO-Nonce","second")
  self.assertIsNone(server.exactly_one_header(headers,"X-IZAKHONO-Nonce"))

 def test_runtime_requires_seven_distinct_role_secrets(self):
  valid={role:(role+"-secret-")*4 for role in ("ingress","policy","worker","registry","reviewer","dispatch","scanner")}
  self.assertTrue(server.validate_role_secrets(valid))
  duplicate=dict(valid); duplicate["scanner"]=duplicate["dispatch"]
  with self.assertRaisesRegex(ValueError,"distinct HMAC secret"):
   server.validate_role_secrets(duplicate)
  short=dict(valid); short["reviewer"]="too-short"
  with self.assertRaisesRegex(ValueError,"at least 32 characters"):
   server.validate_role_secrets(short)
 def test_health(self):
  with urlopen(self.base+"/healthz") as r: self.assertEqual(r.status,200)
 def test_ingress_idempotency(self):
  p=self.event("evt-1"); self.assertEqual(self.request("/v1/events",p)[0],202); status,out=self.request("/v1/events",p); self.assertEqual(status,200); self.assertTrue(out["duplicate"])
 def test_event_timestamp_requires_timezone_aware_iso8601(self):
  p=self.event("evt-invalid-time"); p["occurred_at"]="not-a-date"
  status,out=self.request("/v1/events",p)
  self.assertEqual(status,400)
  self.assertIn("ISO-8601",out["detail"])
  p=self.event("evt-naive-time"); p["occurred_at"]="2026-12-09T12:00:00"
  status,out=self.request("/v1/events",p)
  self.assertEqual(status,400)
  self.assertIn("timezone",out["detail"])
 def test_non_json_content_type_rejected(self):
  status,out=self.request("/v1/events",self.event("evt-content-type"),content_type="text/plain")
  self.assertEqual(status,400)
  self.assertIn("content type",out["detail"])
 def test_worker_outcome_size_is_bounded(self):
  self.request("/v1/events",self.event("evt-large-outcome"))
  self.request("/v1/events/evt-large-outcome/decision",{"entity_id":"iza-ride","mode":"AUTONOMOUS","policy_version":"1.0","actions":["classify_request"]})
  status,out=self.request("/v1/jobs/claim",{"worker_id":"worker-1"})
  self.assertEqual(status,200); job=out["job"]
  status,out=self.request(f"/v1/jobs/{job['id']}/complete",{"worker_id":"worker-1","outcome":{"data":"x"*9000}})
  self.assertEqual(status,400)
  self.assertIn("8192-byte",out["detail"])
 def test_duplicate_json_keys_rejected(self):
  raw=b'{"entity_id":"iza-ride","entity_id":"other","event_id":"evt-dup","event_type":"routine_support_request","occurred_at":"2026-12-09T12:00:00Z","payload":{}}'
  status,out=self.raw_request("/v1/events",raw)
  self.assertEqual(status,400)
  self.assertIn("duplicate JSON",out["detail"])
 def test_nonstandard_json_constant_rejected(self):
  raw=b'{"entity_id":"iza-ride","event_id":"evt-nan","event_type":"routine_support_request","occurred_at":"2026-12-09T12:00:00Z","payload":{"value":NaN}}'
  status,out=self.raw_request("/v1/events",raw)
  self.assertEqual(status,400)
  self.assertIn("non-standard JSON",out["detail"])
 def test_bad_signature(self): self.assertEqual(self.request("/v1/events",self.event("evt-bad"),bad=True)[0],401)
 def test_ingress_key_cannot_submit_policy_decision(self):
  path="/v1/events/evt-role/decision"; payload={"entity_id":"iza-ride","mode":"AUTONOMOUS","policy_version":"1.0","actions":[]}
  raw=json.dumps(payload,separators=(",",":")).encode(); stamp=str(int(time.time())); nonce="role-separation-"+str(time.time_ns())
  sig=server.canonical_signature(server.ROLE_SECRETS["ingress"],stamp,nonce,"POST",path,raw)
  req=Request(self.base+path,data=raw,method="POST",headers={"Content-Type":"application/json","X-IZAKHONO-Timestamp":stamp,"X-IZAKHONO-Nonce":nonce,"X-IZAKHONO-Signature":sig,"X-IZAKHONO-Client":"ingress"})
  try:
   with urlopen(req,timeout=5) as r: status=r.status
  except HTTPError as e: status=e.code
  self.assertEqual(status,403)
 def test_nonce_replay(self):
  p=self.event("evt-nonce"); n="single-use-nonce"; self.assertEqual(self.request("/v1/events",p,n)[0],202); self.assertEqual(self.request("/v1/events",p,n)[0],401)
 def test_emergency_is_held_without_jobs(self):
  p=self.event("evt-emergency"); p["event_type"]="hijacking_report"; self.request("/v1/events",p)
  status,out=self.request("/v1/events/evt-emergency/decision",{"entity_id":"iza-ride","mode":"EMERGENCY","policy_version":"1.0","actions":["notify_configured_emergency_channel"]})
  self.assertEqual(status,202); self.assertEqual(out["state"],"HELD"); self.assertEqual(out["queued_actions"],0)
 def test_allowlisted_job_can_be_claimed_and_completed(self):
  self.request("/v1/events",self.event("evt-job"))
  self.assertEqual(self.request("/v1/events/evt-job/decision",{"entity_id":"iza-ride","mode":"AUTONOMOUS","policy_version":"1.0","actions":["classify_request"]})[0],202)
  status,out=self.request("/v1/jobs/claim",{"worker_id":"worker-1"}); self.assertEqual(status,200); job=out["job"]; self.assertEqual(job["action"],"classify_request")
  status,out=self.request(f"/v1/jobs/{job['id']}/complete",{"worker_id":"worker-1","outcome":{"ok":True}}); self.assertEqual(status,200); self.assertTrue(out["completed"])
 def test_worker_cannot_claim_as_another_identity(self):
  status,out=self.request("/v1/jobs/claim",{"worker_id":"worker-2"})
  self.assertEqual(status,400)
  self.assertIn("not authorized",out["detail"])

 def test_worker_cannot_complete_job_as_another_identity(self):
  self.request("/v1/events",self.event("evt-worker-owner"))
  self.request("/v1/events/evt-worker-owner/decision",{"entity_id":"iza-ride","mode":"AUTONOMOUS","policy_version":"1.0","actions":["classify_request"]})
  status,out=self.request("/v1/jobs/claim",{"worker_id":"worker-1"})
  self.assertEqual(status,200); job=out["job"]
  status,out=self.request(f"/v1/jobs/{job['id']}/complete",{"worker_id":"worker-2","outcome":{"ok":True}})
  self.assertEqual(status,400)
  self.assertIn("not authorized",out["detail"])
 def test_unknown_action_rejected(self):
  self.request("/v1/events",self.event("evt-unsafe"))
  self.assertEqual(self.request("/v1/events/evt-unsafe/decision",{"entity_id":"iza-ride","mode":"AUTONOMOUS","policy_version":"1.0","actions":["charge_card"]})[0],422)
 def test_audit_is_append_only(self):
  self.request("/v1/events",self.event("evt-audit-append-only"))
  with server.connect() as c:
   row=c.execute("SELECT seq FROM audit LIMIT 1").fetchone(); self.assertIsNotNone(row)
   with self.assertRaises(Exception): c.execute("UPDATE audit SET action='tampered' WHERE seq=?",(row["seq"],))
 def test_policy_decision_retry_is_idempotent(self):
  self.request("/v1/events",self.event("evt-decision-retry"))
  payload={"entity_id":"iza-ride","mode":"AUTONOMOUS","policy_version":"1.0","actions":["classify_request"]}
  first=self.request("/v1/events/evt-decision-retry/decision",payload)
  second=self.request("/v1/events/evt-decision-retry/decision",payload)
  self.assertEqual(first[0],202)
  self.assertEqual(second[0],200)
  self.assertTrue(second[1]["already_decided"])
 def test_duplicate_event_id_with_changed_payload_is_rejected(self):
  original=self.event("evt-conflict"); original["payload"]={"fare":100}
  self.assertEqual(self.request("/v1/events",original)[0],202)
  changed=self.event("evt-conflict"); changed["payload"]={"fare":1}
  status,out=self.request("/v1/events",changed)
  self.assertEqual(status,409)
  self.assertEqual(out["error"],"event_id_conflict")
 def test_expired_lease_at_attempt_limit_is_dead_lettered(self):
  self.request("/v1/events",self.event("evt-lease-exhausted"))
  self.request("/v1/events/evt-lease-exhausted/decision",{"entity_id":"iza-ride","mode":"AUTONOMOUS","policy_version":"1.0","actions":["classify_request"]})
  status,out=self.request("/v1/jobs/claim",{"worker_id":"worker-1"})
  self.assertEqual(status,200); job=out["job"]
  with server.connect() as c:
   c.execute("UPDATE jobs SET attempts=?,lease_until=? WHERE id=?",(server.MAX_ATTEMPTS,int(time.time())-1,job["id"]))
  status,out=self.request("/v1/jobs/claim",{"worker_id":"worker-1"})
  self.assertEqual(status,200); self.assertIsNone(out["job"])
  with server.connect() as c:
   row=c.execute("SELECT status,last_error FROM jobs WHERE id=?",(job["id"],)).fetchone()
  self.assertEqual(row["status"],"DEAD")
  self.assertEqual(row["last_error"],"lease_expired_after_max_attempts")

 def provider_registration(self):
  return {
   "schema_version":"1.0","provider_id":"provider-0001","applicant_type":"registered_business",
   "provider":{"legal_name":"Example Mobility","contact_phone":"+27123456789","contact_email":"ops@example.test","operating_areas":["Johannesburg"]},
   "drivers":[{"driver_ref":"driver-0001","identity_verification_ref":"id-ref-001","licence_verification_ref":"lic-ref-001","contact_verified":True,"terms_accepted":True}],
   "vehicles":[{"vehicle_ref":"vehicle-0001","registration_number":"ABC123GP","vin_ref":"vin-ref-001","vehicle_class":"sedan","ownership_authority_ref":"owner-ref-001","licence_evidence_ref":"lic-ref-vehicle","insurance_evidence_ref":"insurance-ref","inspection_ref":"inspection-ref","seat_count":4}],
   "service_offerings":["standard"],"agreement":{"agreement_version":"1.0","accepted":True},
   "submitted_at":"2026-12-09T12:00:00Z"
  }
 def test_authenticated_provider_registry_flow(self):
  status,out=self.request("/v1/providers/registration",{"entity_id":"iza-ride","submitted_by":"nav-intake","registration":self.provider_registration()})
  self.assertEqual(status,201); self.assertEqual(out["status"],"SUBMITTED")
  reviews=[
   ("provider","provider-0001",{"identity_or_entity_verified":True,"contact_verified":True,"agreement_current":True,"nav_credentials_current":True}),
   ("driver","driver-0001",{"identity_verified":True,"licence_verified":True,"terms_accepted":True}),
   ("vehicle","vehicle-0001",{"ownership_authority_verified":True,"vehicle_licence_current":True,"insurance_current_and_service_appropriate":True,"inspection_passed":True,"vehicle_identity_matches":True})
  ]
  for subject_type,subject_ref,checks in reviews:
   path=f"/v1/providers/provider-0001/reviews/{subject_type}/{subject_ref}"
   status,out=self.request(path,{"entity_id":"iza-ride","reviewer_ref":"reviewer-1","checks":checks,"expires_at":"2027-12-31T00:00:00Z"})
   self.assertEqual(status,200); self.assertEqual(out["review_status"],"VERIFIED")
  # No clean scan results have been recorded. Activation must remain held even
  # after human reviews until the trusted scanner records every clean result.
  status,out=self.request("/v1/providers/provider-0001/activate",{"entity_id":"iza-ride","reviewer_ref":"reviewer-1"})
  self.assertEqual(status,200); self.assertFalse(out["activated"])
  self.assertIn("scan_not_clean", " ".join(out["reasons"]))
  status,out=self.request("/v1/providers/provider-0001/eligibility",{"entity_id":"iza-ride"})
  self.assertEqual(status,200); self.assertFalse(out["eligible"])
 def test_authenticated_scanner_records_hash_bound_clean_result(self):
  registration=self.provider_registration(); registration["provider_id"]="provider-scanner-0001"
  status,out=self.request("/v1/providers/registration",{"entity_id":"iza-ride-scanner-test","submitted_by":"nav-intake","registration":registration})
  self.assertEqual(status,201)
  scanned_at="2026-12-09T12:30:00Z"
  payload={"entity_id":"iza-ride-scanner-test","scanner_ref":"scanner-1","sha256":"a"*64,"status":"CLEAN","scanned_at":scanned_at}
  status,out=self.request("/v1/providers/provider-scanner-0001/evidence/id-ref-001/scan-result",payload)
  self.assertEqual(status,200)
  self.assertEqual(out["scan_status"],"CLEAN")
  with server.connect() as c:
   row=c.execute("SELECT scan_status,sha256,scanned_by,scanned_at FROM nav_provider_evidence WHERE entity_id=? AND provider_id=? AND evidence_ref=?",("iza-ride-scanner-test","provider-scanner-0001","id-ref-001")).fetchone()
  self.assertEqual(row["scan_status"],"CLEAN")
  self.assertEqual(row["sha256"],"a"*64)
  self.assertEqual(row["scanned_by"],"scanner-1")
  self.assertEqual(row["scanned_at"],"2026-12-09T12:30:00+00:00")

 def test_scanner_cannot_spoof_configured_principal(self):
  status,out=self.request("/v1/providers/provider-0001/evidence/id-ref-001/scan-result",
   {"entity_id":"iza-ride","scanner_ref":"attacker","sha256":"b"*64,"status":"CLEAN","scanned_at":"2026-12-09T12:30:00Z"})
  self.assertEqual(status,403)
  self.assertEqual(out["error"],"scanner_principal_not_authorized")

 def test_non_scanner_role_cannot_submit_scan_result(self):
  status,out=self.request("/v1/providers/provider-0001/evidence/id-ref-001/scan-result",
   {"entity_id":"iza-ride","scanner_ref":"scanner-1","sha256":"b"*64,"status":"CLEAN","scanned_at":"2026-12-09T12:30:00Z"},
   role_override="reviewer")
  self.assertEqual(status,403)

 def test_provider_registry_role_separation(self):
  status,out=self.request("/v1/providers/provider-0001/activate",{"entity_id":"iza-ride","reviewer_ref":"reviewer-1"},role_override="registry")
  self.assertEqual(status,403)
 def test_reviewer_cannot_spoof_another_principal(self):
  status,out=self.request("/v1/providers/provider-0001/activate",{"entity_id":"iza-ride","reviewer_ref":"spoofed-reviewer"})
  self.assertEqual(status,403)


 def test_assignment_routes_enforce_separate_registry_reviewer_and_dispatch_roles(self):
  status,out=self.request("/v1/assignments",{
   "entity_id":"iza-ride","assignment_id":"assignment-0001","provider_id":"provider-0001",
   "driver_ref":"driver-0001","vehicle_ref":"vehicle-0001","service_category":"standard",
   "requested_by":"attacker","expires_at":"2027-01-01T00:00:00Z"})
  self.assertEqual(status,403)
  self.assertEqual(out["error"],"registry_principal_not_authorized")
  status,out=self.request("/v1/assignments/assignment-0001/review",{
   "entity_id":"iza-ride","reviewer_ref":"attacker","decision":"APPROVE"})
  self.assertEqual(status,403)
  self.assertEqual(out["error"],"reviewer_principal_not_authorized")
  status,out=self.request("/v1/assignments/verify",{
   "entity_id":"iza-ride","provider_id":"provider-0001","driver_ref":"driver-0001",
   "vehicle_ref":"vehicle-0001","service_category":"standard"},role_override="reviewer")
  self.assertEqual(status,403)
  self.assertEqual(out["error"],"client_role_not_authorized")

 def test_assignment_verification_route_fails_closed_without_assignment(self):
  status,out=self.request("/v1/assignments/verify",{
   "entity_id":"iza-ride","provider_id":"provider-0001","driver_ref":"driver-0001",
   "vehicle_ref":"vehicle-0001","service_category":"standard"})
  self.assertEqual(status,400)
  self.assertIn("provider not found",out["detail"])


 def test_authenticated_driver_vehicle_assignment_end_to_end(self):
  from datetime import datetime, timezone, timedelta
  now=datetime.now(timezone.utc)
  now_iso=now.isoformat()
  expiry=(now+timedelta(days=30)).isoformat()
  entity="iza-ride-e2e"
  provider="provider-e2e-0001"
  driver="driver-e2e-0001"
  vehicle="vehicle-e2e-0001"
  registration=self.provider_registration()
  registration["provider_id"]=provider
  registration["drivers"][0]["driver_ref"]=driver
  registration["vehicles"][0]["vehicle_ref"]=vehicle
  registration["submitted_at"]=now_iso

  status,out=self.request("/v1/providers/registration",{
   "entity_id":entity,"submitted_by":"nav-intake","registration":registration})
  self.assertEqual(status,201)
  self.assertEqual(out["status"],"SUBMITTED")

  with server.connect() as c:
   evidence=c.execute(
    "SELECT evidence_ref FROM nav_provider_evidence WHERE entity_id=? AND provider_id=?",
    (entity,provider)).fetchall()
  for row in evidence:
   status,out=self.request(
    f"/v1/providers/{provider}/evidence/{row['evidence_ref']}/scan-result",
    {"entity_id":entity,"scanner_ref":"scanner-1","sha256":"c"*64,
     "status":"CLEAN","scanned_at":now_iso})
   self.assertEqual(status,200)

  reviews=[
   ("provider",provider,{"identity_or_entity_verified":True,"contact_verified":True,
    "agreement_current":True,"nav_credentials_current":True}),
   ("driver",driver,{"identity_verified":True,"licence_verified":True,"terms_accepted":True}),
   ("vehicle",vehicle,{"ownership_authority_verified":True,"vehicle_licence_current":True,
    "insurance_current_and_service_appropriate":True,"inspection_passed":True,
    "vehicle_identity_matches":True})
  ]
  for subject_type,subject_ref,checks in reviews:
   status,out=self.request(
    f"/v1/providers/{provider}/reviews/{subject_type}/{subject_ref}",
    {"entity_id":entity,"reviewer_ref":"reviewer-1","checks":checks,"expires_at":expiry})
   self.assertEqual(status,200)
   self.assertEqual(out["review_status"],"VERIFIED")

  status,out=self.request(f"/v1/providers/{provider}/activate",
   {"entity_id":entity,"reviewer_ref":"reviewer-1"})
  self.assertEqual(status,200)
  self.assertTrue(out["activated"])

  assignment_id="assignment-e2e-0001"
  assignment_payload={"entity_id":entity,"assignment_id":assignment_id,
   "provider_id":provider,"driver_ref":driver,"vehicle_ref":vehicle,
   "service_category":"standard","requested_by":"nav-intake","expires_at":expiry}
  status,out=self.request("/v1/assignments",assignment_payload)
  self.assertEqual(status,201)
  self.assertEqual(out["status"],"PENDING_REVIEW")

  verify_payload={"entity_id":entity,"provider_id":provider,"driver_ref":driver,
   "vehicle_ref":vehicle,"service_category":"standard"}
  status,out=self.request("/v1/assignments/verify",verify_payload)
  self.assertEqual(status,400)
  self.assertIn("no active driver/vehicle assignment",out["detail"])

  status,out=self.request(f"/v1/assignments/{assignment_id}/review",
   {"entity_id":entity,"reviewer_ref":"reviewer-1","decision":"APPROVE"})
  self.assertEqual(status,200)
  self.assertTrue(out["approved"])
  self.assertEqual(out["status"],"ACTIVE")

  status,out=self.request("/v1/assignments/verify",verify_payload)
  self.assertEqual(status,200)
  self.assertTrue(out["verified"])
  self.assertEqual(out["assignment_id"],assignment_id)
  self.assertEqual(out["entity_id"],entity)
  self.assertEqual(out["driver_ref"],driver)
  self.assertEqual(out["vehicle_ref"],vehicle)
  self.assertEqual(out["service_category"],"standard")

  wrong_scope=dict(verify_payload,vehicle_ref="vehicle-other-0001")
  status,out=self.request("/v1/assignments/verify",wrong_scope)
  self.assertEqual(status,400)

  status,out=self.request(f"/v1/assignments/{assignment_id}/suspend",
   {"entity_id":entity,"reviewer_ref":"reviewer-1","reason_code":"vehicle_removed_from_service"})
  self.assertEqual(status,200)
  self.assertEqual(out["status"],"SUSPENDED")
  status,out=self.request("/v1/assignments/verify",verify_payload)
  self.assertEqual(status,400)

  with server.connect() as c:
   actions=[row[0] for row in c.execute(
    "SELECT action FROM nav_provider_audit WHERE entity_id=? AND provider_id=? ORDER BY seq",
    (entity,provider)).fetchall()]
  self.assertIn("DRIVER_VEHICLE_ASSIGNMENT_SUBMITTED",actions)
  self.assertIn("DRIVER_VEHICLE_ASSIGNMENT_REVIEWED",actions)
  self.assertIn("DRIVER_VEHICLE_ASSIGNMENT_SUSPENDED",actions)

if __name__=="__main__": unittest.main()
