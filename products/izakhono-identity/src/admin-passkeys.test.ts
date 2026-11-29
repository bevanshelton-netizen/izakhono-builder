import assert from "node:assert/strict";
import { IzakhonoAdminPasskeys, type PasskeyChallenge, type PasskeyCredential } from "./admin-passkeys";

class Challenges {
  rows = new Map<string, PasskeyChallenge>();
  async put(row: PasskeyChallenge) { this.rows.set(row.id, row); }
  async consume(id: string, purpose: PasskeyChallenge["purpose"], now: string) {
    const row = this.rows.get(id);
    if (!row || row.purpose !== purpose || row.expiresAt <= now) return null;
    this.rows.delete(id);
    return row;
  }
}
class Credentials {
  rows: PasskeyCredential[] = [];
  async getByCredentialId(id: string) { return this.rows.find(x => x.credentialId === id) ?? null; }
  async listForSubject(id: string) { return this.rows.filter(x => x.subjectId === id); }
  async insert(row: PasskeyCredential) { this.rows.push(row); }
  async updateCounter(id: string, counter: number) { const row = this.rows.find(x => x.id === id)!; row.counter = counter; }
  async revoke(id: string, at: string) { const row = this.rows.find(x => x.id === id)!; row.revokedAt = at; }
}
const challenges = new Challenges();
const credentials = new Credentials();
const sessions: Array<{ subjectId: string; credentialId: string; tokenHash: string; createdAt: string; expiresAt: string }> = [];
const revokedCredentialSessions: string[] = [];
const events: Array<{ type: string; outcome: string }> = [];
const principal = { subjectId: "owner_1", status: "active" as const, roles: ["owner"] };
let allow = true;
const verifier = {
  async verifyRegistration(input: { response: unknown; expectedChallenge: string; expectedOrigin: string; expectedRpId: string }) {
    assert.equal(input.expectedOrigin, "https://admin.izakhono.example");
    assert.equal(input.expectedRpId, "izakhono.example");
    const responseId = input.response && typeof input.response === "object" && "id" in input.response ? String((input.response as { id: unknown }).id) : "credential_1";
    return { verified: true, userVerified: true, credentialId: responseId, publicKey: new Uint8Array([1,2,3]), counter: 0 };
  },
  async verifyAuthentication(input: { response: unknown; credential: PasskeyCredential; expectedChallenge: string; expectedOrigin: string; expectedRpId: string }) {
    assert.equal(input.expectedOrigin, "https://admin.izakhono.example");
    return { verified: true, userVerified: true, newCounter: input.credential.counter + 1 };
  },
};
const service = new IzakhonoAdminPasskeys(
  { origin: "https://admin.izakhono.example", rpId: "izakhono.example", sessionTtlSeconds: 3600 },
  challenges, credentials,
  { async get(id: string) { return id === principal.subjectId ? principal : null; } },
  { async create(row) { sessions.push(row); }, async revokeByTokenHash() {}, async revokeByCredentialId(id: string) { revokedCredentialSessions.push(id); } },
  verifier,
  { async allow() { return allow; }, async record(event) { events.push({ type: event.type, outcome: event.outcome }); } },
);

async function main() {
  const enrollment = await service.beginEnrollment("owner_1", new Date("2026-11-29T00:00:00Z"));
  assert.equal((await service.finishEnrollment({ subjectId: "owner_1", challengeId: enrollment.challengeId, response: {} }, new Date("2026-11-29T00:00:01Z"))).credentialId, "credential_1");
  await assert.rejects(() => service.finishEnrollment({ subjectId: "owner_1", challengeId: enrollment.challengeId, response: {} }), /invalid, expired, or already used/);
  const secondEnrollment = await service.beginEnrollment("owner_1", new Date("2026-11-29T00:00:02Z"));
  await service.finishEnrollment({ subjectId: "owner_1", challengeId: secondEnrollment.challengeId, response: { id: "credential_2" } }, new Date("2026-11-29T00:00:03Z"));
  assert.equal(credentials.rows.length, 2);

  const auth = await service.beginAuthentication(new Date("2026-11-29T00:01:00Z"));
  const result = await service.finishAuthentication({ challengeId: auth.challengeId, credentialId: "credential_1", response: { id: "credential_1" } }, new Date("2026-11-29T00:01:01Z"));
  assert.match(result.cookie, /^__Host-izakhono_admin=.*; Path=\/; Secure; HttpOnly; SameSite=Strict;/);
  assert.equal(sessions.length, 1);
  assert.notEqual(sessions[0].tokenHash, result.cookie.split("=")[1].split(";")[0]);
  await assert.rejects(() => service.finishAuthentication({ challengeId: auth.challengeId, credentialId: "credential_1", response: { id: "credential_1" } }), /invalid, expired, or already used/);

  const wrongAction = await service.beginStepUp("owner_1", "admin:passkey:revoke");
  await assert.rejects(() => service.finishStepUp({
    subjectId: "owner_1", credentialId: "credential_1", challengeId: wrongAction.challengeId,
    action: "admin:role:change", response: { id: "credential_1" },
  }), /bound to another action/);
  const stepUp = await service.beginStepUp("owner_1", "admin:passkey:revoke");
  await service.finishStepUp({
    subjectId: "owner_1", credentialId: "credential_1", challengeId: stepUp.challengeId,
    action: "admin:passkey:revoke", response: { id: "credential_1" },
  });
  assert.ok(events.some(event => event.type === "admin.passkey.step-up" && event.outcome === "success"));

  const id = credentials.rows[0].id;
  await service.revokeCredential("owner_1", id, new Date("2026-11-29T00:02:00Z"));
  assert.equal(credentials.rows.filter(row => !row.revokedAt).length, 1);
  await assert.rejects(() => service.revokeCredential("owner_1", credentials.rows[1].id), /final active trusted passkey/);
  const revokedAuth = await service.beginAuthentication();
  await assert.rejects(() => service.finishAuthentication({ challengeId: revokedAuth.challengeId, credentialId: "credential_1", response: { id: "credential_1" } }), /unavailable/);

  allow = false;
  await assert.rejects(() => service.beginEnrollment("owner_1"), /FORTRESS denied/);
  assert.ok(events.some(event => event.type === "admin.passkey.authentication" && event.outcome === "success"));
  assert.ok(events.some(event => event.type === "admin.passkey.revocation" && event.outcome === "success"));
  assert.deepEqual(revokedCredentialSessions, ["credential_1"]);
  console.log("IZAKHONO administrator passkey orchestration tests: PASS");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
