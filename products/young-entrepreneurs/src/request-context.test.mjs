import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveAdultRequestContext,
  authorizationFailureResponse,
} from "./request-context.mjs";

const request = () => new Request("https://example.invalid/api/learners/l1", {
  headers: { "content-type": "application/json" },
});
const route = { programmeId: "p1", learnerId: "l1" };
const principal = { id: "adult-1", active: true };
const membership = {
  id: "membership-1",
  principalId: "adult-1",
  programmeId: "p1",
  status: "active",
  role: "GUARDIAN",
  guardianLinks: [{ learnerId: "l1", status: "verified", revokedAt: null }],
  consents: [
    { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null },
    { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: null },
  ],
};
const learner = { id: "l1", programmeId: "p1", status: "active" };
const adapters = {
  authenticateFortress: async () => principal,
  loadMembershipContext: async () => membership,
  loadLearner: async () => learner,
};

test("resolves trusted context using authenticated principal and route scope", async () => {
  const result = await resolveAdultRequestContext(request(), route, adapters);
  assert.equal(result.ok, true);
  assert.equal(result.context.principalId, "adult-1");
  assert.equal(result.context.programmeId, "p1");
  assert.equal(result.context.sessionActive, true);
});

test("does not accept client-supplied role or principal from request body", async () => {
  const forged = new Request("https://example.invalid/api/learners/l1", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ role: "PROGRAMME_ADMIN", principalId: "attacker", programmeId: "p2" }),
  });
  let membershipArgs;
  const result = await resolveAdultRequestContext(forged, route, {
    ...adapters,
    loadMembershipContext: async (args) => { membershipArgs = args; return membership; },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(membershipArgs, { principalId: "adult-1", programmeId: "p1" });
  assert.equal(result.context.role, "GUARDIAN");
});

test("fails closed when FORTRESS is unavailable", async () => {
  const result = await resolveAdultRequestContext(request(), route, {
    ...adapters,
    authenticateFortress: async () => { throw new Error("identity offline"); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.response.status, 503);
  assert.deepEqual(await result.response.json(), { error: "identity_authority_unavailable" });
});

test("rejects absent or inactive FORTRESS principal", async () => {
  for (const invalid of [null, { id: "adult-1", active: false }, { id: "", active: true }]) {
    const result = await resolveAdultRequestContext(request(), route, {
      ...adapters,
      authenticateFortress: async () => invalid,
    });
    assert.equal(result.ok, false);
    assert.equal(result.response.status, 401);
  }
});

test("rejects missing route identifiers before querying programme data", async () => {
  let queried = false;
  const result = await resolveAdultRequestContext(request(), { programmeId: "p1" }, {
    ...adapters,
    loadMembershipContext: async () => { queried = true; return membership; },
  });
  assert.equal(result.ok, false);
  assert.equal(result.response.status, 400);
  assert.equal(queried, false);
});


test("rejects pending, suspended, or revoked programme memberships", async () => {
  for (const status of ["pending", "suspended", "revoked"]) {
    const result = await resolveAdultRequestContext(request(), route, {
      ...adapters,
      loadMembershipContext: async () => ({ ...membership, status }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.response.status, 403);
  }
});

test("hides missing and cross-programme records as not found", async () => {
  const cases = [
    { loadMembershipContext: async () => null },
    { loadLearner: async () => ({ ...learner, programmeId: "p2" }) },
    { loadMembershipContext: async () => ({ ...membership, principalId: "other" }) },
    { loadMembershipContext: async () => ({ ...membership, programmeId: "p2" }) },
  ];
  for (const overrides of cases) {
    const result = await resolveAdultRequestContext(request(), route, { ...adapters, ...overrides });
    assert.equal(result.ok, false);
    assert.equal(result.response.status, 404);
  }
});

test("fails closed when programme data service is unavailable", async () => {
  const result = await resolveAdultRequestContext(request(), route, {
    ...adapters,
    loadLearner: async () => { throw new Error("database offline"); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.response.status, 503);
});

test("requires all trusted adapters", async () => {
  const result = await resolveAdultRequestContext(request(), route, {});
  assert.equal(result.ok, false);
  assert.equal(result.response.status, 503);
});

test("maps denied policy to a non-cacheable forbidden response", async () => {
  const response = authorizationFailureResponse({ allowed: false, reason: "cohort_scope_required" });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    error: "forbidden",
    reason: "cohort_scope_required",
  });
});

test("refuses to convert an allowed decision into an error response", () => {
  assert.throws(() => authorizationFailureResponse({ allowed: true }), TypeError);
});
