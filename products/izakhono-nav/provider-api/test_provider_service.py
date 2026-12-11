import hashlib, hmac, json, os, tempfile, threading, time, unittest, urllib.request, urllib.error
from http.server import ThreadingHTTPServer
import provider_service as svc

class ProviderApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        svc.DB_PATH=os.path.join(cls.tmp.name,"test.sqlite3")
        svc.SECRETS={r:(r.upper()+"_SECRET_").ljust(40,"x") for r in svc.ROLES}
        cls.http=ThreadingHTTPServer(("127.0.0.1",0),svc.Handler)
        cls.thread=threading.Thread(target=cls.http.serve_forever,daemon=True); cls.thread.start()
        cls.base=f"http://127.0.0.1:{cls.http.server_port}"
    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown(); cls.thread.join(); cls.http.server_close(); cls.tmp.cleanup()
    def call(self,path,payload,role="registration",nonce=None):
        raw=json.dumps(payload,separators=(",",":")).encode(); ts=str(int(time.time())); nonce=nonce or ("nonce-"+str(time.time_ns()))
        sig=svc.canonical(svc.SECRETS[role],ts,nonce,"POST",path,raw)
        req=urllib.request.Request(self.base+path,data=raw,method="POST",headers={"Content-Type":"application/json","X-IZAKHONO-Client":role,"X-IZAKHONO-Timestamp":ts,"X-IZAKHONO-Nonce":nonce,"X-IZAKHONO-Signature":sig})
        try:
            with urllib.request.urlopen(req) as r: return r.status,json.loads(r.read())
        except urllib.error.HTTPError as e: return e.code,json.loads(e.read())
    def test_provider_lifecycle_and_dispatch_eligibility(self):
        pid="provider-0001"; eid="entity-0001"; ref="evidence-0001"; path="/v1/providers/register"
        self.assertEqual(self.call(path,{"provider_id":pid,"entity_id":eid,"legal_name":"Test Fleet","service_categories":["standard"]})[0],201)
        ep=f"/v1/providers/{pid}/evidence"
        self.assertEqual(self.call(ep,{"evidence_ref":ref,"subject_type":"provider","subject_ref":pid,"evidence_type":"company_registration","sha256":"a"*64})[0],201)
        self.assertEqual(self.call(f"/v1/providers/{pid}/evidence/{ref}/scan-result",{"scan_status":"CLEAN"},"scanner")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/reviews/{ref}",{"decision":"APPROVED"},"reviewer")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/activate",{"service_category":"standard"},"reviewer")[0],200)
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"standard"},"dispatch")
        self.assertEqual(code,200); self.assertTrue(result["eligible"]); self.assertEqual(result["decision"],"ELIGIBLE")
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"executive"},"dispatch")
        self.assertEqual(code,200); self.assertFalse(result["eligible"])
        code,result=self.call(f"/v1/providers/{pid}/suspend",{"reason":"Category review","service_category":"standard"},"reviewer")
        self.assertEqual(code,200); self.assertEqual(result["status"],"SUSPENDED")
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"standard"},"dispatch")
        self.assertEqual(code,200); self.assertFalse(result["eligible"])
    def test_incomplete_evidence_cannot_activate(self):
        pid="provider-0002"
        self.assertEqual(self.call("/v1/providers/register",{"provider_id":pid,"entity_id":"entity-0002","legal_name":"Incomplete","service_categories":["airport"]})[0],201)
        code,result=self.call(f"/v1/providers/{pid}/activate",{"service_category":"airport"},"reviewer")
        self.assertEqual(code,409); self.assertEqual(result["error"],"evidence_incomplete")
    def test_replay_is_rejected(self):
        nonce="replay-"+str(time.time_ns()); path="/v1/providers/register"
        data={"provider_id":"provider-0003","entity_id":"entity-0003","legal_name":"Replay","service_categories":["shared"]}
        self.assertEqual(self.call(path,data,nonce=nonce)[0],201)
        self.assertEqual(self.call(path,{"provider_id":"provider-0004","entity_id":"entity-0004","legal_name":"Replay 2","service_categories":["shared"]},nonce=nonce)[0],401)

    def test_expired_evidence_is_rejected(self):
        pid="provider-0005"
        self.assertEqual(self.call("/v1/providers/register",{"provider_id":pid,"entity_id":"entity-0005","legal_name":"Expired Evidence","service_categories":["executive"]})[0],201)
        code,result=self.call(f"/v1/providers/{pid}/evidence",{"evidence_ref":"evidence-0005","subject_type":"provider","subject_ref":pid,"evidence_type":"provider_identity","sha256":"b"*64,"expires_at":"2000-01-01T00:00:00Z"})
        self.assertEqual(code,400); self.assertEqual(result["error"],"invalid_evidence_metadata")

    def test_registration_role_cannot_review_evidence(self):
        code,result=self.call("/v1/providers/provider-0001/reviews/evidence-0001",{"decision":"APPROVED"},"registration")
        self.assertEqual(code,401); self.assertEqual(result["error"],"unauthorized")

    def test_driver_evidence_cannot_activate_provider(self):
        pid="provider-0006"; eid="entity-0006"; ref="driver-doc-0006"
        self.assertEqual(self.call("/v1/providers/register",{"provider_id":pid,"entity_id":eid,"legal_name":"Driver Evidence Only","service_categories":["standard"]})[0],201)
        ep=f"/v1/providers/{pid}/evidence"
        self.assertEqual(self.call(ep,{"evidence_ref":ref,"subject_type":"driver","subject_ref":"driver-0006","evidence_type":"driver_identity","sha256":"c"*64})[0],201)
        self.assertEqual(self.call(f"/v1/providers/{pid}/evidence/{ref}/scan-result",{"scan_status":"CLEAN"},"scanner")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/reviews/{ref}",{"decision":"APPROVED"},"reviewer")[0],200)
        code,result=self.call(f"/v1/providers/{pid}/activate",{"service_category":"standard"},"reviewer")
        self.assertEqual(code,409); self.assertEqual(result["error"],"evidence_incomplete")

    def test_provider_evidence_must_match_provider_subject(self):
        pid="provider-0007"
        self.assertEqual(self.call("/v1/providers/register",{"provider_id":pid,"entity_id":"entity-0007","legal_name":"Subject Binding","service_categories":["business"]})[0],201)
        code,result=self.call(f"/v1/providers/{pid}/evidence",{"evidence_ref":"provider-doc-0007","subject_type":"provider","subject_ref":"someone-else","evidence_type":"provider_identity","sha256":"d"*64})
        self.assertEqual(code,400); self.assertEqual(result["error"],"invalid_evidence_metadata")

    def test_each_category_requires_separate_activation(self):
        pid="provider-0008"; eid="entity-0008"; ref="evidence-0008"
        self.assertEqual(self.call("/v1/providers/register",{"provider_id":pid,"entity_id":eid,"legal_name":"Multi Category","service_categories":["standard","airport"]})[0],201)
        ep=f"/v1/providers/{pid}/evidence"
        self.assertEqual(self.call(ep,{"evidence_ref":ref,"subject_type":"provider","subject_ref":pid,"evidence_type":"provider_identity","sha256":"e"*64})[0],201)
        self.assertEqual(self.call(f"/v1/providers/{pid}/evidence/{ref}/scan-result",{"scan_status":"CLEAN"},"scanner")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/reviews/{ref}",{"decision":"APPROVED"},"reviewer")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/activate",{"service_category":"standard"},"reviewer")[0],200)
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"airport"},"dispatch")
        self.assertEqual(code,200); self.assertFalse(result["eligible"])
        self.assertEqual(self.call(f"/v1/providers/{pid}/activate",{"service_category":"airport"},"reviewer")[0],200)
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"airport"},"dispatch")
        self.assertEqual(code,200); self.assertTrue(result["eligible"])


    def test_dispatch_rechecks_evidence_after_activation(self):
        pid="provider-0009"; eid="entity-0009"; ref="evidence-0009"
        self.assertEqual(self.call("/v1/providers/register",{"provider_id":pid,"entity_id":eid,"legal_name":"Evidence Recheck","service_categories":["standard"]})[0],201)
        ep=f"/v1/providers/{pid}/evidence"
        self.assertEqual(self.call(ep,{"evidence_ref":ref,"subject_type":"provider","subject_ref":pid,"evidence_type":"provider_identity","sha256":"f"*64,"expires_at":"2030-01-01T00:00:00Z"})[0],201)
        self.assertEqual(self.call(f"/v1/providers/{pid}/evidence/{ref}/scan-result",{"scan_status":"CLEAN"},"scanner")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/reviews/{ref}",{"decision":"APPROVED"},"reviewer")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/activate",{"service_category":"standard"},"reviewer")[0],200)
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"standard"},"dispatch")
        self.assertEqual(code,200); self.assertTrue(result["eligible"])
        self.assertEqual(self.call(f"/v1/providers/{pid}/evidence/{ref}/scan-result",{"scan_status":"INFECTED"},"scanner")[0],200)
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"standard"},"dispatch")
        self.assertEqual(code,200); self.assertFalse(result["eligible"])
        self.assertEqual(self.call(f"/v1/providers/{pid}/evidence/{ref}/scan-result",{"scan_status":"CLEAN"},"scanner")[0],200)
        self.assertEqual(self.call(f"/v1/providers/{pid}/reviews/{ref}",{"decision":"REJECTED","reason":"Evidence rejected on re-review"},"reviewer")[0],200)
        code,result=self.call(f"/v1/providers/{pid}/eligibility",{"entity_id":eid,"service_category":"standard"},"dispatch")
        self.assertEqual(code,200); self.assertFalse(result["eligible"])

if __name__=="__main__": unittest.main()
