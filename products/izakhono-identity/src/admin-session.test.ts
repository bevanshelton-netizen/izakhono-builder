import assert from "node:assert/strict";
import { clearAdminSessionCookie, resolveAdminSession, revokeAdminSession } from "./admin-session";

async function main() {
  const token = "a".repeat(64);
  let receivedHash = "";
  let revokedHash = "";
  let cutoff = "";
  const principal = { subjectId: "owner_1", status: "active" as const, roles: ["owner"] };
  const store = {
    async resolveByTokenHash(hash: string, now: string, idleCutoff: string) {
      receivedHash = hash; cutoff = idleCutoff;
      assert.equal(now, "2026-11-29T12:00:00.000Z");
      return principal;
    },
    async revokeByTokenHash(hash: string) { revokedHash = hash; },
  };
  const now = new Date("2026-11-29T12:00:00.000Z");
  assert.equal(await resolveAdminSession({ cookieHeader: `other=x; __Host-izakhono_admin=${token}`, store, now }), principal);
  assert.notEqual(receivedHash, token);
  assert.equal(cutoff, "2026-11-29T11:30:00.000Z");
  assert.equal(await resolveAdminSession({ cookieHeader: `__Host-izakhono_admin=${token}; __Host-izakhono_admin=${token}`, store, now }), null);
  assert.equal(await resolveAdminSession({ cookieHeader: "__Host-izakhono_admin=invalid", store, now }), null);
  const cleared = await revokeAdminSession({ cookieHeader: `__Host-izakhono_admin=${token}`, store, now });
  assert.equal(revokedHash, receivedHash);
  assert.match(cleared, /HttpOnly; SameSite=Strict; Max-Age=0/);
  assert.match(clearAdminSessionCookie(), /^__Host-izakhono_admin=/);
  console.log("IZAKHONO admin session resolver tests: PASS");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
