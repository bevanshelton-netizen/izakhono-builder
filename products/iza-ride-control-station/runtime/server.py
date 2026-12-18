#!/usr/bin/env python3
"""Private durable event runtime for IZA RIDE Control Station. Standard library only."""
import hashlib,hmac,json,os,re,sqlite3,time,uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from threading import BoundedSemaphore
from pathlib import Path
from urllib.parse import urlparse
import provider_registry
HOST=os.getenv("IZA_RIDE_CONTROL_HOST","127.0.0.1"); PORT=int(os.getenv("IZA_RIDE_CONTROL_PORT","9987"))
DB_PATH=Path(os.getenv("IZA_RIDE_CONTROL_DB","./iza-ride-control.db"))
WORKER_ID=os.getenv("IZA_RIDE_WORKER_ID","")
REGISTRY_ID=os.getenv("IZA_RIDE_REGISTRY_ID","")
REVIEWER_ID=os.getenv("IZA_RIDE_REVIEWER_ID","")
SCANNER_ID=os.getenv("IZA_RIDE_SCANNER_ID","")
ROLE_SECRETS={
 "ingress":os.getenv("IZA_RIDE_INGRESS_HMAC_SECRET",""),
 "policy":os.getenv("IZA_RIDE_POLICY_HMAC_SECRET",""),
 "worker":os.getenv("IZA_RIDE_WORKER_HMAC_SECRET",""),
 "registry":os.getenv("IZA_RIDE_REGISTRY_HMAC_SECRET",""),
 "reviewer":os.getenv("IZA_RIDE_REVIEWER_HMAC_SECRET",""),
 "dispatch":os.getenv("IZA_RIDE_DISPATCH_HMAC_SECRET",""),
 "scanner":os.getenv("IZA_RIDE_SCANNER_HMAC_SECRET",""),
}
MAX_BODY=256*1024; REQUEST_SOCKET_TIMEOUT_SECONDS=15; MAX_CONCURRENT_REQUESTS=64; CLOCK_SKEW_SECONDS=300; MAX_ATTEMPTS=8; LEASE_SECONDS=60
SAFE_AUTOMATIC_ACTIONS={"notify_requester_of_unavailability","queue_for_safe_retry","close_expired_offer","record_dispatch_decision","announce_navigation_unavailable","record_route_change","hold_financial_posting","request_trip_state_reconciliation","preserve_event","preserve_relevant_evidence","restrict_sensitive_data_access","pause_affected_workflow","disable_affected_capability","retry_with_backoff","notify_duty_channel","classify_request","send_policy_approved_response","create_case_if_unresolved","refresh_provider_eligibility_cache","record_provider_status","block_provider_from_new_assignments","notify_provider_and_operations"}
ID_RE=re.compile(r"^[A-Za-z0-9._:-]{1,160}$")
SCHEMA="""
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,entity_id TEXT NOT NULL,event_id TEXT NOT NULL,event_type TEXT NOT NULL,occurred_at TEXT NOT NULL,payload_json TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'RECEIVED',policy_mode TEXT,policy_version TEXT,received_at INTEGER NOT NULL,decided_at INTEGER,UNIQUE(entity_id,event_id));
CREATE INDEX IF NOT EXISTS events_state_idx ON events(state,received_at);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,entity_id TEXT NOT NULL,event_id TEXT NOT NULL,action TEXT NOT NULL,payload_json TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'PENDING',attempts INTEGER NOT NULL DEFAULT 0,available_at INTEGER NOT NULL,lease_owner TEXT,lease_until INTEGER,last_error TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(entity_id,event_id,action),FOREIGN KEY(entity_id,event_id) REFERENCES events(entity_id,event_id));
CREATE INDEX IF NOT EXISTS jobs_claim_idx ON jobs(status,available_at,lease_until);
CREATE TABLE IF NOT EXISTS nonces(nonce TEXT PRIMARY KEY,seen_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,entity_id TEXT NOT NULL,event_id TEXT,actor TEXT NOT NULL,action TEXT NOT NULL,details_json TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
"""
def connect():
 DB_PATH.parent.mkdir(parents=True,exist_ok=True); c=sqlite3.connect(DB_PATH,timeout=30,isolation_level=None); c.row_factory=sqlite3.Row; c.execute("PRAGMA foreign_keys=ON"); c.execute("PRAGMA busy_timeout=30000"); return c
def initialize():
 with connect() as c:
  c.executescript(SCHEMA)
  provider_registry.initialize(c)
def audit(c,entity,event_id,actor,action,details):
 c.execute("INSERT INTO audit(entity_id,event_id,actor,action,details_json,created_at) VALUES(?,?,?,?,?,?)",(entity,event_id,actor,action,json.dumps(details,separators=(",",":"),sort_keys=True),int(time.time())))
def valid_id(v): return isinstance(v,str) and bool(ID_RE.fullmatch(v))
def exactly_one_header(headers,name):
 values=headers.get_all(name,[])
 return values[0] if len(values)==1 else None
def require_worker_identity(worker):
 if not valid_id(worker) or not WORKER_ID or worker!=WORKER_ID:
  raise ValueError("worker_id is not authorized for this runtime")
def canonical_signature(secret,timestamp,nonce,method,path,body):
 digest=hashlib.sha256(body).hexdigest(); msg=f"{timestamp}.{nonce}.{method.upper()}.{path}.{digest}".encode(); return hmac.new(secret.encode(),msg,hashlib.sha256).hexdigest()
class BoundedThreadingHTTPServer(ThreadingHTTPServer):
 def __init__(self,server_address,handler_class):
  self._request_slots=BoundedSemaphore(MAX_CONCURRENT_REQUESTS)
  super().__init__(server_address,handler_class)
 def process_request(self,request,client_address):
  if not self._request_slots.acquire(blocking=False):
   try:
    request.sendall(b"HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\nRetry-After: 5\r\n\r\n")
   except OSError:
    pass
   self.shutdown_request(request)
   return
  try:
   super().process_request(request,client_address)
  except Exception:
   self._request_slots.release()
   raise
 def process_request_thread(self,request,client_address):
  try:
   super().process_request_thread(request,client_address)
  finally:
   self._request_slots.release()
class Handler(BaseHTTPRequestHandler):
 def setup(self):
  super().setup()
  self.connection.settimeout(REQUEST_SOCKET_TIMEOUT_SECONDS)
 server_version="IZAKHONO-ControlStation/0.1"
 def log_message(self,fmt,*args): print(f"{self.log_date_time_string()} {self.command} {self.path.split('?')[0]}")
 def send_json(self,status,value):
  raw=json.dumps(value,separators=(",",":"),sort_keys=True).encode(); self.send_response(status); self.send_header("Content-Type","application/json; charset=utf-8"); self.send_header("Content-Length",str(len(raw))); self.send_header("Cache-Control","no-store"); self.send_header("X-Content-Type-Options","nosniff"); self.end_headers(); self.wfile.write(raw)
 def read_body(self):
  if self.headers.get_all("Transfer-Encoding",[]): raise ValueError("transfer encoding is not supported")
  lengths=self.headers.get_all("Content-Length",[])
  if len(lengths)!=1 or not lengths[0].isdigit(): raise ValueError("exactly one valid content length is required")
  if exactly_one_header(self.headers,"Content-Type") is None or self.headers.get_content_type()!="application/json": raise ValueError("exactly one application/json content type is required")
  n=int(lengths[0])
  if n<1 or n>MAX_BODY: raise ValueError("body size outside allowed range")
  raw=self.rfile.read(n)
  if len(raw)!=n: raise ValueError("incomplete request body")
  def unique_object(pairs):
   result={}
   for key,value in pairs:
    if key in result: raise ValueError("duplicate JSON object key")
    result[key]=value
   return result
  def reject_constant(value): raise ValueError("non-standard JSON numeric constant")
  value=json.loads(raw.decode("utf-8"),object_pairs_hook=unique_object,parse_constant=reject_constant)
  if not isinstance(value,dict): raise ValueError("JSON body must be an object")
  return raw,value
 def authenticate(self,raw,path):
  role=("ingress" if path=="/v1/events" else "policy" if path.startswith("/v1/events/") and path.endswith("/decision") else "worker" if path.startswith("/v1/jobs/") else "registry" if path=="/v1/providers/registration" else "reviewer" if (path.startswith("/v1/providers/") and ("/reviews/" in path or path.endswith("/activate"))) or (path.startswith("/v1/assignments/") and (path.endswith("/review") or path.endswith("/suspend"))) else "scanner" if path.startswith("/v1/providers/") and "/evidence/" in path and path.endswith("/scan-result") else "dispatch" if (path.startswith("/v1/providers/") and path.endswith("/eligibility")) or path=="/v1/assignments/verify" else "registry" if path=="/v1/assignments" else "")
  if not role or exactly_one_header(self.headers,"X-IZAKHONO-Client")!=role:
   self.send_json(403,{"error":"client_role_not_authorized"}); return False
  secret=ROLE_SECRETS.get(role,"")
  if not secret: self.send_json(503,{"error":"role_authentication_not_configured"}); return False
  ts=exactly_one_header(self.headers,"X-IZAKHONO-Timestamp") or ""; nonce=exactly_one_header(self.headers,"X-IZAKHONO-Nonce") or ""; sig=exactly_one_header(self.headers,"X-IZAKHONO-Signature") or ""
  try: stamp=int(ts)
  except ValueError: self.send_json(401,{"error":"invalid_authentication"}); return False
  now=int(time.time())
  if abs(now-stamp)>CLOCK_SKEW_SECONDS or not valid_id(nonce): self.send_json(401,{"error":"stale_or_invalid_authentication"}); return False
  expected=canonical_signature(secret,ts,nonce,self.command,path,raw)
  if not hmac.compare_digest(expected,sig): self.send_json(401,{"error":"invalid_authentication"}); return False
  try:
   with connect() as c:
    c.execute("BEGIN IMMEDIATE"); c.execute("DELETE FROM nonces WHERE seen_at<?",(now-2*CLOCK_SKEW_SECONDS,)); c.execute("INSERT INTO nonces(nonce,seen_at) VALUES(?,?)",(nonce,now)); c.commit()
  except sqlite3.IntegrityError: self.send_json(401,{"error":"replayed_request"}); return False
  return True
 def do_GET(self):
  path=urlparse(self.path).path
  if path=="/healthz": self.send_json(200,{"ok":True,"service":"iza-ride-control-station","mode":"private-runtime"})
  else: self.send_json(404,{"error":"not_found"})
 def do_POST(self):
  path=urlparse(self.path).path
  try: raw,body=self.read_body()
  except (ValueError,UnicodeDecodeError,json.JSONDecodeError) as e: self.send_json(400,{"error":"invalid_request","detail":str(e)}); return
  if not self.authenticate(raw,path): return
  try:
   if path=="/v1/events": self.ingest_event(body)
   elif path=="/v1/providers/registration": self.register_provider(body)
   elif path.startswith("/v1/providers/") and "/reviews/" in path: self.review_provider(path,body)
   elif path.startswith("/v1/providers/") and path.endswith("/activate"): self.activate_provider(path,body)
   elif path.startswith("/v1/providers/") and path.endswith("/eligibility"): self.provider_eligibility(path,body)
   elif path.startswith("/v1/providers/") and "/evidence/" in path and path.endswith("/scan-result"): self.record_evidence_scan(path,body)
   elif path=="/v1/assignments": self.create_assignment(body)
   elif path.startswith("/v1/assignments/") and path.endswith("/review"): self.review_assignment(path,body)
   elif path.startswith("/v1/assignments/") and path.endswith("/suspend"): self.suspend_assignment(path,body)
   elif path=="/v1/assignments/verify": self.verify_assignment(body)
   elif path=="/v1/jobs/claim": self.claim_job(body)
   elif path.startswith("/v1/events/") and path.endswith("/decision"): self.record_decision(path[len("/v1/events/"):-len("/decision")].strip("/"),body)
   elif path.startswith("/v1/jobs/") and path.endswith("/complete"): self.complete_job(path[len("/v1/jobs/"):-len("/complete")].strip("/"),body)
   elif path.startswith("/v1/jobs/") and path.endswith("/retry"): self.retry_job(path[len("/v1/jobs/"):-len("/retry")].strip("/"),body)
   else: self.send_json(404,{"error":"not_found"})
  except ValueError as e: self.send_json(400,{"error":"invalid_request","detail":str(e)})
  except sqlite3.Error: self.send_json(503,{"error":"storage_unavailable"})
 def register_provider(self,b):
  if not REGISTRY_ID or b.get("submitted_by")!=REGISTRY_ID:
   self.send_json(403,{"error":"registry_principal_not_authorized"}); return
  with connect() as c:
   result=provider_registry.submit_registration(c,b.get("entity_id"),b.get("registration"),b.get("submitted_by"))
  self.send_json(201,result)
 def review_provider(self,path,b):
  if not REVIEWER_ID or b.get("reviewer_ref")!=REVIEWER_ID:
   self.send_json(403,{"error":"reviewer_principal_not_authorized"}); return
  parts=path.strip("/").split("/")
  if len(parts)!=6 or parts[0]!="v1" or parts[1]!="providers" or parts[3]!="reviews":
   self.send_json(404,{"error":"not_found"}); return
  with connect() as c:
   result=provider_registry.record_subject_review(c,b.get("entity_id"),parts[2],parts[4],parts[5],b.get("checks"),b.get("reviewer_ref"),b.get("expires_at"),b.get("reason_code"))
  self.send_json(200,result)
 def activate_provider(self,path,b):
  if not REVIEWER_ID or b.get("reviewer_ref")!=REVIEWER_ID:
   self.send_json(403,{"error":"reviewer_principal_not_authorized"}); return
  parts=path.strip("/").split("/")
  if len(parts)!=4 or parts[0]!="v1" or parts[1]!="providers" or parts[3]!="activate":
   self.send_json(404,{"error":"not_found"}); return
  with connect() as c:
   result=provider_registry.activate_provider(c,b.get("entity_id"),parts[2],b.get("reviewer_ref"))
  self.send_json(200,result)
 def record_evidence_scan(self,path,b):
  if not SCANNER_ID or b.get("scanner_ref")!=SCANNER_ID:
   self.send_json(403,{"error":"scanner_principal_not_authorized"}); return
  parts=path.strip("/").split("/")
  if len(parts)!=6 or parts[0]!="v1" or parts[1]!="providers" or parts[3]!="evidence" or parts[5]!="scan-result":
   self.send_json(404,{"error":"not_found"}); return
  with connect() as c:
   result=provider_registry.record_evidence_scan(c,b.get("entity_id"),parts[2],parts[4],b.get("sha256"),b.get("status"),b.get("scanner_ref"),b.get("scanned_at"))
  self.send_json(200,result)
 def create_assignment(self,b):
  if not REGISTRY_ID or b.get("requested_by")!=REGISTRY_ID:
   self.send_json(403,{"error":"registry_principal_not_authorized"}); return
  with connect() as c:
   result=provider_registry.create_driver_vehicle_assignment(
    c,b.get("entity_id"),b.get("assignment_id"),b.get("provider_id"),
    b.get("driver_ref"),b.get("vehicle_ref"),b.get("service_category"),
    b.get("requested_by"),b.get("expires_at"))
  self.send_json(201,result)
 def review_assignment(self,path,b):
  if not REVIEWER_ID or b.get("reviewer_ref")!=REVIEWER_ID:
   self.send_json(403,{"error":"reviewer_principal_not_authorized"}); return
  parts=path.strip("/").split("/")
  if len(parts)!=4 or parts[0]!="v1" or parts[1]!="assignments" or parts[3]!="review":
   self.send_json(404,{"error":"not_found"}); return
  with connect() as c:
   result=provider_registry.review_driver_vehicle_assignment(
    c,b.get("entity_id"),parts[2],b.get("reviewer_ref"),b.get("decision"),
    b.get("reason_code"))
  self.send_json(200,result)
 def suspend_assignment(self,path,b):
  if not REVIEWER_ID or b.get("reviewer_ref")!=REVIEWER_ID:
   self.send_json(403,{"error":"reviewer_principal_not_authorized"}); return
  parts=path.strip("/").split("/")
  if len(parts)!=4 or parts[0]!="v1" or parts[1]!="assignments" or parts[3]!="suspend":
   self.send_json(404,{"error":"not_found"}); return
  with connect() as c:
   result=provider_registry.suspend_driver_vehicle_assignment(
    c,b.get("entity_id"),parts[2],b.get("reviewer_ref"),b.get("reason_code"))
  self.send_json(200,result)
 def verify_assignment(self,b):
  with connect() as c:
   result=provider_registry.verify_driver_vehicle_assignment(
    c,b.get("entity_id"),b.get("provider_id"),b.get("driver_ref"),
    b.get("vehicle_ref"),b.get("service_category"))
  self.send_json(200,result)
 def provider_eligibility(self,path,b):
  parts=path.strip("/").split("/")
  if len(parts)!=4 or parts[0]!="v1" or parts[1]!="providers" or parts[3]!="eligibility":
   self.send_json(404,{"error":"not_found"}); return
  with connect() as c:
   result=provider_registry.evaluate_provider(c,b.get("entity_id"),parts[2],service_category=b.get("service_category"))
  self.send_json(200,result)
 def ingest_event(self,b):
  entity,eid,etype,occurred,payload=b.get("entity_id"),b.get("event_id"),b.get("event_type"),b.get("occurred_at"),b.get("payload",{})
  if not all(valid_id(v) for v in (entity,eid,etype)): raise ValueError("entity_id, event_id and event_type must be valid identifiers")
  if not isinstance(occurred,str) or not occurred or len(occurred)>80: raise ValueError("occurred_at must be an ISO-8601 timestamp")
  try: parsed=datetime.fromisoformat(occurred.replace("Z","+00:00"))
  except ValueError: raise ValueError("occurred_at must be an ISO-8601 timestamp")
  if parsed.tzinfo is None or parsed.utcoffset() is None: raise ValueError("occurred_at must include a timezone offset")
  if not isinstance(payload,dict): raise ValueError("payload must be an object")
  now=int(time.time())
  with connect() as c:
   c.execute("BEGIN IMMEDIATE"); payload_json=json.dumps(payload,separators=(",",":"),sort_keys=True)
   old=c.execute("SELECT state,event_type,occurred_at,payload_json FROM events WHERE entity_id=? AND event_id=?",(entity,eid)).fetchone()
   if old:
    same=(old["event_type"]==etype and old["occurred_at"]==occurred and old["payload_json"]==payload_json)
    state=old["state"]; c.commit()
    if not same: self.send_json(409,{"error":"event_id_conflict"}); return
    self.send_json(200,{"accepted":True,"duplicate":True,"state":state}); return
   c.execute("INSERT INTO events(entity_id,event_id,event_type,occurred_at,payload_json,received_at) VALUES(?,?,?,?,?,?)",(entity,eid,etype,occurred,payload_json,now))
   audit(c,entity,eid,"authenticated-ingress","EVENT_ACCEPTED",{"event_type":etype}); c.commit()
  self.send_json(202,{"accepted":True,"duplicate":False,"state":"RECEIVED"})
 def record_decision(self,eid,b):
  entity,mode,version,actions=b.get("entity_id"),b.get("mode"),b.get("policy_version"),b.get("actions",[])
  if not valid_id(eid) or not valid_id(entity) or mode not in ("AUTONOMOUS","DEGRADED","SAFE_HOLD","HUMAN_REVIEW","EMERGENCY"): raise ValueError("valid event, entity and policy mode required")
  if not isinstance(version,str) or not version or len(version)>80: raise ValueError("policy_version required")
  withheld=b.get("withheld_actions",[])
  if not isinstance(actions,list) or len(actions)>32 or any(not isinstance(a,str) for a in actions): raise ValueError("actions must be at most 32 strings")
  if not isinstance(withheld,list) or len(withheld)>32 or any(not isinstance(a,str) for a in withheld): raise ValueError("withheld_actions must be at most 32 strings")
  now=int(time.time())
  with connect() as c:
   c.execute("BEGIN IMMEDIATE"); ev=c.execute("SELECT * FROM events WHERE entity_id=? AND event_id=?",(entity,eid)).fetchone()
   if not ev: c.rollback(); self.send_json(404,{"error":"event_not_found"}); return
   if ev["state"]!="RECEIVED":
    state=ev["state"]; c.commit(); self.send_json(200,{"recorded":False,"already_decided":True,"state":state}); return
   queued=actions if mode in ("AUTONOMOUS","DEGRADED") else []; rejected=[a for a in queued if a not in SAFE_AUTOMATIC_ACTIONS]
   if rejected: c.rollback(); self.send_json(422,{"error":"action_not_allowlisted","actions":rejected}); return
   state="DECIDED" if mode in ("AUTONOMOUS","DEGRADED") else "HELD"
   c.execute("UPDATE events SET state=?,policy_mode=?,policy_version=?,decided_at=? WHERE entity_id=? AND event_id=?",(state,mode,version,now,entity,eid))
   for action in queued:
    c.execute("INSERT OR IGNORE INTO jobs(id,entity_id,event_id,action,payload_json,status,attempts,available_at,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING',0,?,?,?)",("job_"+uuid.uuid4().hex,entity,eid,action,json.dumps({"event_type":ev["event_type"]}),now,now,now))
   audit(c,entity,eid,"policy-engine","POLICY_DECISION_RECORDED",{"mode":mode,"policy_version":version,"actions_queued":len(queued),"held_actions":actions if mode not in ("AUTONOMOUS","DEGRADED") else [],"withheld_actions":withheld,"state":state}); c.commit()
  self.send_json(202,{"recorded":True,"state":state,"queued_actions":len(queued)})
 def authorized_worker(self,b):
  worker=b.get("worker_id")
  require_worker_identity(worker)
  if not WORKER_ID or worker!=WORKER_ID: raise ValueError("worker identity is not authorized on this runtime")
  return worker
 def claim_job(self,b):
  worker=self.authorized_worker(b)
  now=int(time.time())
  with connect() as c:
   c.execute("BEGIN IMMEDIATE")
   exhausted=c.execute("SELECT * FROM jobs WHERE status='LEASED' AND lease_until<? AND attempts>=?",(now,MAX_ATTEMPTS)).fetchall()
   for expired in exhausted:
    c.execute("UPDATE jobs SET status='DEAD',lease_owner=NULL,lease_until=NULL,last_error='lease_expired_after_max_attempts',updated_at=? WHERE id=?",(now,expired["id"]))
    audit(c,expired["entity_id"],expired["event_id"],"runtime","JOB_DEAD_LETTERED",{"job_id":expired["id"],"reason":"lease_expired_after_max_attempts","attempts":expired["attempts"]})
   row=c.execute("SELECT * FROM jobs WHERE (status='PENDING' AND available_at<=?) OR (status='LEASED' AND lease_until<? AND attempts<?) ORDER BY available_at,created_at LIMIT 1",(now,now,MAX_ATTEMPTS)).fetchone()
   if not row: c.commit(); self.send_json(200,{"job":None}); return
   c.execute("UPDATE jobs SET status='LEASED',lease_owner=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE id=?",(worker,now+LEASE_SECONDS,now,row["id"]))
   audit(c,row["entity_id"],row["event_id"],worker,"JOB_LEASED",{"job_id":row["id"],"action":row["action"],"attempt":row["attempts"]+1})
   claimed=c.execute("SELECT * FROM jobs WHERE id=?",(row["id"],)).fetchone(); c.commit()
  result=dict(claimed); result["payload"]=json.loads(result.pop("payload_json")); self.send_json(200,{"job":result,"lease_seconds":LEASE_SECONDS})
 def complete_job(self,jid,b):
  worker=self.authorized_worker(b); outcome=b.get("outcome",{})
  if not valid_id(jid) or not isinstance(outcome,dict): raise ValueError("job_id and object outcome required")
  if len(json.dumps(outcome,separators=(",",":"),ensure_ascii=False).encode("utf-8"))>8192: raise ValueError("outcome exceeds 8192-byte limit")
  now=int(time.time())
  with connect() as c:
   c.execute("BEGIN IMMEDIATE"); row=c.execute("SELECT * FROM jobs WHERE id=?",(jid,)).fetchone()
   if not row: c.rollback(); self.send_json(404,{"error":"job_not_found"}); return
   if row["status"]!="LEASED" or row["lease_owner"]!=worker or row["lease_until"]<now: c.rollback(); self.send_json(409,{"error":"lease_not_owned_or_expired"}); return
   c.execute("UPDATE jobs SET status='COMPLETED',lease_owner=NULL,lease_until=NULL,updated_at=? WHERE id=?",(now,jid))
   audit(c,row["entity_id"],row["event_id"],worker,"JOB_COMPLETED",{"job_id":jid,"outcome":outcome}); c.commit()
  self.send_json(200,{"completed":True})
 def retry_job(self,jid,b):
  worker=self.authorized_worker(b); error=str(b.get("error","unspecified"))[:1000]
  if not valid_id(jid): raise ValueError("job_id required")
  now=int(time.time())
  with connect() as c:
   c.execute("BEGIN IMMEDIATE"); row=c.execute("SELECT * FROM jobs WHERE id=?",(jid,)).fetchone()
   if not row: c.rollback(); self.send_json(404,{"error":"job_not_found"}); return
   if row["status"]!="LEASED" or row["lease_owner"]!=worker or row["lease_until"]<now: c.rollback(); self.send_json(409,{"error":"lease_not_owned_or_expired"}); return
   dead=row["attempts"]>=MAX_ATTEMPTS; delay=min(3600,2**min(row["attempts"],10)); status="DEAD" if dead else "PENDING"
   c.execute("UPDATE jobs SET status=?,available_at=?,lease_owner=NULL,lease_until=NULL,last_error=?,updated_at=? WHERE id=?",(status,now if dead else now+delay,error,now,jid))
   audit(c,row["entity_id"],row["event_id"],worker,"JOB_DEAD_LETTERED" if dead else "JOB_RETRY_SCHEDULED",{"job_id":jid,"attempt":row["attempts"],"delay_seconds":0 if dead else delay,"error":error}); c.commit()
  self.send_json(200,{"retried":not dead,"dead_lettered":dead,"delay_seconds":0 if dead else delay})
def validate_role_secrets(secrets):
 required=("ingress","policy","worker","registry","reviewer","dispatch","scanner")
 if not isinstance(secrets,dict) or any(not isinstance(secrets.get(role),str) or len(secrets[role])<32 for role in required):
  raise ValueError("all seven role HMAC secrets must be present and at least 32 characters")
 values=[secrets[role] for role in required]
 if len(set(values))!=len(required):
  raise ValueError("each runtime role must use a distinct HMAC secret")
 return True
def main():
 try:
  validate_role_secrets(ROLE_SECRETS)
 except ValueError as e:
  raise SystemExit(str(e))
 if not valid_id(WORKER_ID):
  raise SystemExit("Set IZA_RIDE_WORKER_ID to the one worker principal authorized on this runtime.")
 initialize(); print(f"IZA RIDE private runtime listening on {HOST}:{PORT}"); BoundedThreadingHTTPServer((HOST,PORT),Handler).serve_forever()
if __name__=="__main__": main()
