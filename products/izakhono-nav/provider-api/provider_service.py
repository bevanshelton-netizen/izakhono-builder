#!/usr/bin/env python3
"""NAV-owned provider qualification API. Standard-library HTTP + SQLite WAL."""
import datetime, hashlib, hmac, json, os, re, sqlite3, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

DB_PATH = os.environ.get("NAV_PROVIDER_DB", "/data/providers.sqlite3")
HOST = os.environ.get("NAV_PROVIDER_HOST", "0.0.0.0")
PORT = int(os.environ.get("NAV_PROVIDER_PORT", "8790"))
MAX_BODY = 65536
CATEGORIES = {"standard", "executive", "shared", "access", "airport", "business"}
ROLES = ("registration", "reviewer", "scanner", "dispatch")
SECRETS = {r: os.environ.get("NAV_PROVIDER_" + r.upper() + "_HMAC_SECRET", "") for r in ROLES}
ID_RE = re.compile(r"^[A-Za-z0-9._:-]{8,160}$")

def connect():
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript("""
    CREATE TABLE IF NOT EXISTS providers(
      provider_id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, legal_name TEXT NOT NULL,
      categories TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'UNDER_REVIEW',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS evidence(
      provider_id TEXT NOT NULL REFERENCES providers(provider_id), evidence_ref TEXT NOT NULL,
      subject_type TEXT NOT NULL, subject_ref TEXT NOT NULL, evidence_type TEXT NOT NULL,
      sha256 TEXT NOT NULL, scan_status TEXT NOT NULL DEFAULT 'PENDING',
      review_status TEXT NOT NULL DEFAULT 'PENDING', expires_at TEXT,
      created_at TEXT NOT NULL, PRIMARY KEY(provider_id,evidence_ref));
    CREATE TABLE IF NOT EXISTS provider_categories(
      provider_id TEXT NOT NULL REFERENCES providers(provider_id),
      category TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'UNDER_REVIEW',
      updated_at TEXT NOT NULL, PRIMARY KEY(provider_id,category));
    CREATE TABLE IF NOT EXISTS nonces(
      role TEXT NOT NULL, nonce TEXT NOT NULL, seen_at INTEGER NOT NULL,
      PRIMARY KEY(role,nonce));
    CREATE TABLE IF NOT EXISTS audit(
      audit_id TEXT PRIMARY KEY, actor_role TEXT NOT NULL, action TEXT NOT NULL,
      provider_id TEXT, detail TEXT NOT NULL, created_at TEXT NOT NULL);
    """)
    # Backfill category state for databases created before category-level approval.
    for row in db.execute("SELECT provider_id,categories,status,updated_at FROM providers").fetchall():
        for category in json.loads(row["categories"]):
            db.execute("INSERT OR IGNORE INTO provider_categories VALUES(?,?,?,?)",
              (row["provider_id"],category,row["status"],row["updated_at"]))
    db.commit()
    return db

def now_iso():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

def expiry_valid(value):
    if not value: return True
    try:
        parsed = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None: return False
        return parsed > datetime.datetime.now(datetime.timezone.utc)
    except (TypeError, ValueError):
        return False

def canonical(secret, ts, nonce, method, path, body):
    digest = hashlib.sha256(body).hexdigest()
    msg = f"{ts}.{nonce}.{method.upper()}.{path}.{digest}".encode()
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()

def audit(db, role, action, provider_id, detail):
    db.execute("INSERT INTO audit VALUES(?,?,?,?,?,?)",
      (str(uuid.uuid4()), role, action, provider_id, json.dumps(detail, separators=(",",":"), sort_keys=True), now_iso()))

def response(handler, status, payload):
    data = json.dumps(payload, separators=(",",":"), sort_keys=True).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)

class Handler(BaseHTTPRequestHandler):
    server_version = "NAV-Provider-API"
    sys_version = ""
    def log_message(self, *_):
        return
    def body(self):
        if self.headers.get("Transfer-Encoding") is not None:
            raise ValueError("transfer_encoding_not_supported")
        lengths = self.headers.get_all("Content-Length") or []
        if len(lengths) != 1 or not lengths[0].isdigit():
            raise ValueError("content_length_required")
        n = int(lengths[0])
        if n > MAX_BODY: raise OverflowError("body_too_large")
        if self.headers.get_content_type() != "application/json":
            raise TypeError("application_json_required")
        raw = self.rfile.read(n)
        if len(raw) != n: raise ValueError("incomplete_body")
        def pairs(items):
            out = {}
            for k,v in items:
                if k in out: raise ValueError("duplicate_json_key")
                out[k]=v
            return out
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=pairs,
          parse_constant=lambda _: (_ for _ in ()).throw(ValueError("invalid_json_constant")))
        if not isinstance(value, dict): raise ValueError("json_object_required")
        return raw, value
    def auth(self, raw, path, allowed):
        role = self.headers.get("X-IZAKHONO-Client", "")
        ts = self.headers.get("X-IZAKHONO-Timestamp", "")
        nonce = self.headers.get("X-IZAKHONO-Nonce", "")
        sig = self.headers.get("X-IZAKHONO-Signature", "")
        if role not in allowed or not SECRETS.get(role) or len(SECRETS[role]) < 32:
            raise PermissionError("unauthorized")
        if not ts.isdigit() or abs(int(time.time())-int(ts)) > 60 or not re.fullmatch(r"[A-Za-z0-9._:-]{16,128}", nonce):
            raise PermissionError("stale_or_invalid_auth")
        expected = canonical(SECRETS[role], ts, nonce, self.command, path, raw)
        if not hmac.compare_digest(expected, sig): raise PermissionError("invalid_signature")
        db = connect()
        try:
            db.execute("DELETE FROM nonces WHERE seen_at < ?", (int(time.time())-120,))
            db.execute("INSERT INTO nonces VALUES(?,?,?)", (role,nonce,int(time.time())))
            db.commit()
        except sqlite3.IntegrityError:
            db.close()
            raise PermissionError("replayed_request")
        return role
    def do_GET(self):
        if self.path == "/healthz":
            ready = all(len(SECRETS.get(role, "")) >= 32 for role in ROLES) and len(set(SECRETS.values())) == len(ROLES)
            return response(self,200 if ready else 503,{"ok":True,"ready":ready,"service":"NAV_PROVIDER_QUALIFICATION","storage":"sqlite-wal","roles_configured":{role:len(SECRETS.get(role,""))>=32 for role in ROLES}})
        return response(self,404,{"ok":False,"error":"not_found"})
    def do_POST(self):
        path = self.path.split("?",1)[0]
        try:
            raw, data = self.body()
            if path == "/v1/providers/register":
                role = self.auth(raw,path,{"registration"})
                pid=data.get("provider_id"); eid=data.get("entity_id"); name=data.get("legal_name")
                cats=data.get("service_categories")
                if not isinstance(pid,str) or not ID_RE.fullmatch(pid) or not isinstance(eid,str) or not ID_RE.fullmatch(eid) or not isinstance(name,str) or not name.strip() or not isinstance(cats,list) or not cats or any(c not in CATEGORIES for c in cats):
                    return response(self,400,{"ok":False,"error":"invalid_registration"})
                db=connect()
                try:
                    db.execute("INSERT INTO providers VALUES(?,?,?,?,?,?,?)",(pid,eid,name.strip(),json.dumps(sorted(set(cats))),"UNDER_REVIEW",now_iso(),now_iso()))
                    for category in sorted(set(cats)):
                        db.execute("INSERT INTO provider_categories VALUES(?,?,?,?)",(pid,category,"UNDER_REVIEW",now_iso()))
                    audit(db,role,"PROVIDER_REGISTERED",pid,{"categories":sorted(set(cats))})
                    db.commit()
                except sqlite3.IntegrityError:
                    return response(self,409,{"ok":False,"error":"provider_already_exists"})
                finally: db.close()
                return response(self,201,{"ok":True,"provider_id":pid,"status":"UNDER_REVIEW"})
            m=re.fullmatch(r"/v1/providers/([^/]+)/evidence",path)
            if m:
                role=self.auth(raw,path,{"registration"})
                pid=unquote(m.group(1)); ref=data.get("evidence_ref"); st=data.get("subject_type"); sr=data.get("subject_ref"); et=data.get("evidence_type"); digest=data.get("sha256"); exp=data.get("expires_at")
                if not isinstance(pid,str) or not ID_RE.fullmatch(pid) or not isinstance(ref,str) or not ID_RE.fullmatch(ref) or not isinstance(st,str) or st not in {"provider","driver","vehicle"} or not isinstance(sr,str) or not ID_RE.fullmatch(sr) or (st=="provider" and sr!=pid) or not isinstance(et,str) or not re.fullmatch(r"[a-z][a-z0-9_]{1,63}",et) or not isinstance(digest,str) or not re.fullmatch(r"[a-f0-9]{64}",digest) or (exp is not None and (not isinstance(exp,str) or not expiry_valid(exp))):
                    return response(self,400,{"ok":False,"error":"invalid_evidence_metadata"})
                db=connect()
                try:
                    db.execute("INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?)",(pid,ref,st,sr,et,digest,"PENDING","PENDING",exp,now_iso()))
                    audit(db,role,"EVIDENCE_REGISTERED",pid,{"evidence_ref":ref,"subject_type":st,"subject_ref":sr,"evidence_type":et,"sha256":digest})
                    db.commit()
                except sqlite3.IntegrityError:
                    return response(self,409,{"ok":False,"error":"provider_or_evidence_exists"})
                finally: db.close()
                return response(self,201,{"ok":True,"evidence_ref":ref,"scan_status":"PENDING","review_status":"PENDING"})
            m=re.fullmatch(r"/v1/providers/([^/]+)/evidence/([^/]+)/scan-result",path)
            if m:
                role=self.auth(raw,path,{"scanner"})
                pid,ref=map(unquote,m.groups()); status=data.get("scan_status")
                if not isinstance(status,str) or status not in {"CLEAN","INFECTED","ERROR"}: return response(self,400,{"ok":False,"error":"invalid_scan_status"})
                db=connect()
                cur=db.execute("UPDATE evidence SET scan_status=? WHERE provider_id=? AND evidence_ref=?",(status,pid,ref))
                if cur.rowcount != 1: db.close(); return response(self,404,{"ok":False,"error":"evidence_not_found"})
                audit(db,role,"EVIDENCE_SCAN_RESULT",pid,{"evidence_ref":ref,"scan_status":status})
                db.commit(); db.close()
                return response(self,200,{"ok":True,"evidence_ref":ref,"scan_status":status})
            m=re.fullmatch(r"/v1/providers/([^/]+)/reviews/([^/]+)",path)
            if m:
                role=self.auth(raw,path,{"reviewer"})
                pid,ref=map(unquote,m.groups()); decision=data.get("decision"); reason=data.get("reason","")
                if not isinstance(decision,str) or decision not in {"APPROVED","REJECTED"} or not isinstance(reason,str) or len(reason)>1000: return response(self,400,{"ok":False,"error":"invalid_review"})
                db=connect()
                cur=db.execute("UPDATE evidence SET review_status=? WHERE provider_id=? AND evidence_ref=?",(decision,pid,ref))
                if cur.rowcount != 1: db.close(); return response(self,404,{"ok":False,"error":"evidence_not_found"})
                audit(db,role,"EVIDENCE_REVIEWED",pid,{"evidence_ref":ref,"decision":decision,"reason":reason})
                db.commit(); db.close()
                return response(self,200,{"ok":True,"evidence_ref":ref,"review_status":decision})
            m=re.fullmatch(r"/v1/providers/([^/]+)/activate",path)
            if m:
                role=self.auth(raw,path,{"reviewer"})
                pid=unquote(m.group(1)); category=data.get("service_category"); db=connect()
                p=db.execute("SELECT * FROM providers WHERE provider_id=?",(pid,)).fetchone()
                ev=db.execute("SELECT * FROM evidence WHERE provider_id=? AND subject_type='provider' AND subject_ref=?",(pid,pid)).fetchall()
                if not p: db.close(); return response(self,404,{"ok":False,"error":"provider_not_found"})
                if not isinstance(category,str) or category not in json.loads(p["categories"]):
                    db.close(); return response(self,400,{"ok":False,"error":"category_not_registered"})
                if p["status"]=="SUSPENDED":
                    db.close(); return response(self,409,{"ok":False,"error":"provider_suspended"})
                if not ev or any(e["scan_status"]!="CLEAN" or e["review_status"]!="APPROVED" or not expiry_valid(e["expires_at"]) for e in ev):
                    db.close(); return response(self,409,{"ok":False,"error":"evidence_incomplete"})
                db.execute("UPDATE provider_categories SET status='ACTIVE',updated_at=? WHERE provider_id=? AND category=?",(now_iso(),pid,category))
                db.execute("UPDATE providers SET status='ACTIVE',updated_at=? WHERE provider_id=?",(now_iso(),pid))
                audit(db,role,"PROVIDER_CATEGORY_ACTIVATED",pid,{"service_category":category,"evidence_count":len(ev)})
                db.commit(); db.close()
                return response(self,200,{"ok":True,"provider_id":pid,"service_category":category,"status":"ACTIVE"})
            m=re.fullmatch(r"/v1/providers/([^/]+)/suspend",path)
            if m:
                role=self.auth(raw,path,{"reviewer"})
                pid=unquote(m.group(1)); reason=data.get("reason",""); category=data.get("service_category")
                if not isinstance(reason,str) or not reason.strip() or len(reason)>1000:
                    return response(self,400,{"ok":False,"error":"suspension_reason_required"})
                db=connect()
                p=db.execute("SELECT * FROM providers WHERE provider_id=?",(pid,)).fetchone()
                if not p: db.close(); return response(self,404,{"ok":False,"error":"provider_not_found"})
                if category is None:
                    db.execute("UPDATE providers SET status='SUSPENDED',updated_at=? WHERE provider_id=?",(now_iso(),pid))
                    db.execute("UPDATE provider_categories SET status='SUSPENDED',updated_at=? WHERE provider_id=?",(now_iso(),pid))
                    action="PROVIDER_SUSPENDED"
                elif isinstance(category,str) and category in json.loads(p["categories"]):
                    db.execute("UPDATE provider_categories SET status='SUSPENDED',updated_at=? WHERE provider_id=? AND category=?",(now_iso(),pid,category))
                    action="PROVIDER_CATEGORY_SUSPENDED"
                else:
                    db.close(); return response(self,400,{"ok":False,"error":"category_not_registered"})
                audit(db,role,action,pid,{"reason":reason,"service_category":category})
                db.commit(); db.close()
                return response(self,200,{"ok":True,"provider_id":pid,"service_category":category,"status":"SUSPENDED"})
            m=re.fullmatch(r"/v1/providers/([^/]+)/eligibility",path)
            if m:
                role=self.auth(raw,path,{"dispatch"})
                pid=unquote(m.group(1)); eid=data.get("entity_id"); cat=data.get("service_category")
                if not isinstance(eid,str) or not ID_RE.fullmatch(eid) or not isinstance(cat,str) or cat not in CATEGORIES: return response(self,400,{"ok":False,"error":"invalid_eligibility_request"})
                db=connect()
                p=db.execute("SELECT * FROM providers WHERE provider_id=? AND entity_id=?",(pid,eid)).fetchone()
                ev=db.execute("SELECT * FROM evidence WHERE provider_id=? AND subject_type='provider' AND subject_ref=?",(pid,pid)).fetchall()
                category_row=db.execute("SELECT status FROM provider_categories WHERE provider_id=? AND category=?",(pid,cat)).fetchone()
                eligible=bool(p and p["status"]=="ACTIVE" and category_row and category_row["status"]=="ACTIVE" and ev and all(x["scan_status"]=="CLEAN" and x["review_status"]=="APPROVED" and expiry_valid(x["expires_at"]) for x in ev))
                reasons=[] if eligible else ["PROVIDER_NOT_ACTIVE_OR_NOT_FOUND","CATEGORY_NOT_APPROVED","EVIDENCE_INCOMPLETE_OR_NOT_CLEAN"]
                audit(db,role,"DISPATCH_ELIGIBILITY_CHECK",pid,{"entity_id":eid,"service_category":cat,"eligible":eligible})
                db.commit(); db.close()
                return response(self,200,{"eligible":eligible,"decision":"ELIGIBLE" if eligible else "INELIGIBLE","provider_status":"ACTIVE" if eligible else (p["status"] if p else "NOT_FOUND"),"reasons":reasons,"policy_version":"NAV-PROVIDER-1.0","checked_at":now_iso()})
            return response(self,404,{"ok":False,"error":"not_found"})
        except PermissionError as e: return response(self,401,{"ok":False,"error":str(e)})
        except OverflowError as e: return response(self,413,{"ok":False,"error":str(e)})
        except TypeError as e: return response(self,415,{"ok":False,"error":str(e)})
        except (ValueError,UnicodeDecodeError,json.JSONDecodeError) as e: return response(self,400,{"ok":False,"error":str(e)})
        except Exception: return response(self,500,{"ok":False,"error":"internal_error"})

if __name__ == "__main__":
    os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
    connect().close()
    ThreadingHTTPServer((HOST,PORT),Handler).serve_forever()
