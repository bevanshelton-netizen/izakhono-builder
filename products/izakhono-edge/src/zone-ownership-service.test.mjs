import test from "node:test";
import assert from "node:assert/strict";
import { authorizeTenantRequest } from "./control-plane-auth.mjs";
import { issueZoneOwnershipChallenge, verifyZoneOwnership } from "./zone-ownership-service.mjs";

const tenantId = "6b8f4b6a-1a5d-4d13-9a54-2d7c8b9f1023";
const zoneId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const challengeId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const request = new Request("https://edge-control.invalid", {
  headers: { authorization: "Bearer signed.token" }
});

async function contextFor(role = "admin") {
  const result = await authorizeTenantRequest({
    request, requestedTenantId: tenantId,
    verifyAccessToken: async () => ({ sub: "operator-1" }),
    findTenantMembership: async ({ subject, tenantId: id }) => ({
      subject, tenantId: id, role, status: "active"
    })
  });
  return result.context;
}

function mockPool({ zoneStatus = "pending", challengeStatus = "pending", expiresAt = new Date(Date.now() + 60000).toISOString() } = {}) {
  const calls = [];
  let savedTokenHash;
  let savedRecordName;
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("SELECT fqdn, status FROM edge.zones")) {
        return { rows: [{ fqdn: "example.org", status: zoneStatus }] };
      }
      if (sql.includes("INSERT INTO edge.zone_ownership_challenges")) {
        savedTokenHash = params[3];
        savedRecordName = params[2];
        return { rows: [{ id: challengeId, expires_at: expiresAt }] };
      }
      if (sql.includes("SELECT c.id, c.record_name") && sql.includes("FOR UPDATE OF c, z")) {
        return { rows: [{
          id: challengeId, record_name: savedRecordName ?? "_izakhono-verification.example.org",
          token_sha256: savedTokenHash, expires_at: expiresAt,
          status: challengeStatus, zone_status: zoneStatus
        }] };
      }
      if (sql.includes("SELECT c.id, c.record_name")) {
        return { rows: [{
          id: challengeId, record_name: savedRecordName ?? "_izakhono-verification.example.org",
          token_sha256: savedTokenHash, expires_at: expiresAt,
          status: challengeStatus, fqdn: "example.org", zone_status: zoneStatus
        }] };
      }
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { pool: { connect: async () => client }, calls, get tokenHash() { return savedTokenHash; }, get recordName() { return savedRecordName; } };
}

test("issues a random TXT proof without writing public DNS", async () => {
  const mock = mockPool();
  const result = await issueZoneOwnershipChallenge({
    pool: mock.pool, tenantContext: await contextFor(), zoneId
  });
  assert.equal(result.recordType, "TXT");
  assert.equal(result.recordName, "_izakhono-verification.example.org");
  assert.match(result.recordValue, /^izakhono-edge-verification=/);
  assert.match(result.instructions, /will not change your records/);
  assert.ok(mock.calls.some((call) => call.sql.includes("INSERT INTO edge.zone_ownership_challenges")));
  assert.equal(mock.calls.some((call) => /INSERT INTO .*dns|UPDATE .*dns/i.test(call.sql)), false);
  assert.equal(mock.tokenHash.length, 64);
  assert.equal(mock.tokenHash.includes(result.recordValue), false);
});

test("rejects viewers and invalid challenge lifetimes before database access", async () => {
  const mock = mockPool();
  await assert.rejects(issueZoneOwnershipChallenge({
    pool: mock.pool, tenantContext: await contextFor("viewer"), zoneId
  }), (error) => error.code === "FORBIDDEN");
  await assert.rejects(issueZoneOwnershipChallenge({
    pool: mock.pool, tenantContext: await contextFor(), zoneId, ttlSeconds: 20
  }), (error) => error.code === "INVALID_INPUT");
  assert.equal(mock.calls.length, 0);
});

test("does not issue a challenge for a zone that is already verified", async () => {
  const mock = mockPool({ zoneStatus: "verified" });
  await assert.rejects(issueZoneOwnershipChallenge({
    pool: mock.pool, tenantContext: await contextFor(), zoneId
  }), (error) => error.code === "ZONE_NOT_CHALLENGEABLE");
  assert.equal(mock.calls.some((call) => call.sql.includes("INSERT INTO edge.zone_ownership_challenges")), false);
});

test("verifies exact TXT proof, consumes challenge and marks zone verified", async () => {
  const mock = mockPool();
  const issued = await issueZoneOwnershipChallenge({
    pool: mock.pool, tenantContext: await contextFor(), zoneId
  });
  const result = await verifyZoneOwnership({
    pool: mock.pool, tenantContext: await contextFor(), zoneId,
    challengeId: issued.challengeId,
    resolveTxt: async (name) => {
      assert.equal(name, issued.recordName);
      return [issued.recordValue];
    }
  });
  assert.equal(result.verified, true);
  assert.ok(mock.calls.some((call) => call.sql.includes("SET status = 'verified', verified_at = now()")));
  assert.ok(mock.calls.some((call) => call.sql.includes("SET status = 'verified', ownership_verified_at = now()")));
  assert.ok(mock.calls.some((call) => call.sql.includes("zone.ownership.verified")));
});

test("rejects missing DNS proof without changing zone state", async () => {
  const mock = mockPool();
  const issued = await issueZoneOwnershipChallenge({
    pool: mock.pool, tenantContext: await contextFor(), zoneId
  });
  await assert.rejects(verifyZoneOwnership({
    pool: mock.pool, tenantContext: await contextFor(), zoneId,
    challengeId: issued.challengeId, resolveTxt: async () => ["unrelated=value"]
  }), (error) => error.code === "DNS_PROOF_NOT_FOUND");
  assert.equal(mock.calls.some((call) => call.sql.includes("SET status = 'verified'")), false);
});

test("rejects expired challenges before DNS lookup", async () => {
  const mock = mockPool({ expiresAt: new Date(Date.now() - 60000).toISOString() });
  let lookedUp = false;
  await assert.rejects(verifyZoneOwnership({
    pool: mock.pool, tenantContext: await contextFor(), zoneId, challengeId,
    resolveTxt: async () => { lookedUp = true; return []; }
  }), (error) => error.code === "CHALLENGE_EXPIRED");
  assert.equal(lookedUp, false);
});

test("fails closed when DNS resolver fails", async () => {
  const mock = mockPool();
  const issued = await issueZoneOwnershipChallenge({
    pool: mock.pool, tenantContext: await contextFor(), zoneId
  });
  await assert.rejects(verifyZoneOwnership({
    pool: mock.pool, tenantContext: await contextFor(), zoneId,
    challengeId: issued.challengeId,
    resolveTxt: async () => { throw new Error("resolver unavailable"); }
  }), (error) => error.code === "DNS_LOOKUP_FAILED");
});
