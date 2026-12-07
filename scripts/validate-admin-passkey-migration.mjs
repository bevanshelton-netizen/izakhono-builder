import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const migration = await readFile("migrations/0032_admin_passkeys_fortress_audit.sql", "utf8");
const db = new DatabaseSync(":memory:");
db.exec(migration);

db.prepare("INSERT INTO izakhono_admin_principals(subject_id,status,roles_json,created_at,updated_at) VALUES(?,?,?,?,?)")
  .run("owner_primary", "active", '["owner"]', "2026-11-29T00:00:00.000Z", "2026-11-29T00:00:00.000Z");
db.prepare("INSERT INTO fortress_security_principals(principal_id,tenant_id,role,active,created_at,updated_at) VALUES(?,?,?,?,?,?)")
  .run("owner_primary", "izakhono", "OWNER", 1, "2026-11-29T00:00:00.000Z", "2026-11-29T00:00:00.000Z");
db.prepare("INSERT INTO izakhono_admin_passkey_credentials(id,subject_id,credential_id,public_key,sign_count,transports_json,created_at) VALUES(?,?,?,?,?,?,?)")
  .run("pky_01", "owner_primary", "cred_01", Buffer.from([1,2,3]), 0, "[]", "2026-11-29T00:00:00.000Z");
db.prepare("INSERT INTO izakhono_admin_sessions(id,subject_id,credential_id,token_hash,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?,?,?)")
  .run("ses_01", "owner_primary", "cred_01", "hash_01", "2026-11-29T00:00:00.000Z", "2026-11-29T01:00:00.000Z", "2026-11-29T00:00:00.000Z");

db.prepare("INSERT INTO izakhono_admin_passkey_challenges(id,challenge,purpose,subject_id,expires_at,created_at,action) VALUES(?,?,?,?,?,?,?)")
  .run("ch_01", "challenge", "step-up", "owner_primary", "2026-11-29T00:05:00.000Z", "2026-11-29T00:00:00.000Z", "admin:passkey:revoke:pky_01");
const consumed = db.prepare("DELETE FROM izakhono_admin_passkey_challenges WHERE id=? AND purpose=? AND expires_at>? RETURNING id,action")
  .get("ch_01", "step-up", "2026-11-29T00:01:00.000Z");
assert.equal(consumed.action, "admin:passkey:revoke:pky_01");
assert.equal(db.prepare("SELECT id FROM izakhono_admin_passkey_challenges WHERE id=?").get("ch_01"), undefined);

db.prepare("INSERT INTO fortress_security_audit_events(id,occurred_at,principal_id,tenant_id,action,resource,outcome,reason,evidence_digest) VALUES(?,?,?,?,?,?,?,?,?)")
  .run("audit_01", "2026-11-29T00:00:00.000Z", "owner_primary", "izakhono", "admin.login", "cred_01", "ALLOWED", "", "digest");
assert.throws(() => db.prepare("UPDATE fortress_security_audit_events SET reason='tampered' WHERE id='audit_01'").run(), /FORTRESS audit events are append-only/);
assert.throws(() => db.prepare("DELETE FROM fortress_security_audit_events WHERE id='audit_01'").run(), /FORTRESS audit events are append-only/);

const rate = db.prepare("INSERT INTO izakhono_admin_passkey_rate_limits(bucket_key,window_start,attempt_count) VALUES(?,?,1) ON CONFLICT(bucket_key) DO UPDATE SET window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END, attempt_count=CASE WHEN window_start<=? THEN 1 ELSE attempt_count+1 END RETURNING attempt_count");
assert.equal(rate.get("ip_hash", "2026-11-29T00:00:00.000Z", "2026-11-28T23:59:00.000Z", "2026-11-28T23:59:00.000Z").attempt_count, 1);
assert.equal(rate.get("ip_hash", "2026-11-29T00:00:30.000Z", "2026-11-28T23:59:30.000Z", "2026-11-28T23:59:30.000Z").attempt_count, 2);
assert.equal(rate.get("ip_hash", "2026-11-29T00:02:00.000Z", "2026-11-29T00:01:00.000Z", "2026-11-29T00:01:00.000Z").attempt_count, 1);

db.close();
console.log("IZAKHONO passkey + FORTRESS migration acceptance checks: PASS");
