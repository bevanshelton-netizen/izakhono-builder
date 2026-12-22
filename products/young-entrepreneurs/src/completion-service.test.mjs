import test from "node:test";
import assert from "node:assert/strict";
import { recordLessonCompletion } from "./completion-service.mjs";

const learner = {
  id: "learner-1",
  programmeId: "programme-1",
  cohortId: "cohort-1",
  ageBand: "9-12",
  status: "active",
};
const lesson = {
  id: "lesson-1",
  programmeId: "programme-1",
  ageBand: "9-12",
  version: 3,
  status: "published",
};
const educator = {
  id: "adult-educator",
  active: true,
};
const membership = {
  id: "membership-1",
  principalId: "adult-educator",
  programmeId: "programme-1",
  status: "active",
  role: "EDUCATOR",
  staffAssignments: [{ programmeId: "programme-1", cohortId: "cohort-1", status: "active", cohortStatus: "active" }],
  enrolments: [{ learnerId: "learner-1", cohortId: "cohort-1", status: "active" }],
  consents: [
    { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null },
    { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: null },
  ],
};
const route = {
  programmeId: "programme-1",
  learnerId: "learner-1",
  lessonId: "lesson-1",
};
const makeRequest = (body = { supervisionConfirmed: true, evidence: { activity: "Completed supervised worksheet" } }, headers = {}) =>
  new Request("https://example.invalid/api/learners/learner-1/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": "completion-attempt-0001",
      ...headers,
    },
    body: JSON.stringify(body),
  });

function makeAdapters(overrides = {}) {
  const calls = [];
  const adapters = {
    authenticateFortress: async () => educator,
    loadMembershipContext: async () => membership,
    loadLearner: async () => learner,
    loadLesson: async () => lesson,
    transaction: async (work) => work({
      recordCompletionOnce: async (args) => {
        calls.push(["completion", args]);
        return { id: "completion-1", created: true };
      },
      awardCompletionPointsOnce: async (args) => {
        calls.push(["points", args]);
        return { awarded: true, total: 10 };
      },
      appendAuditEvent: async (args) => calls.push(["audit", args]),
    }),
    ...overrides,
  };
  return { adapters, calls };
}

test("records supervised completion and awards points inside one transaction", async () => {
  const { adapters, calls } = makeAdapters();
  const response = await recordLessonCompletion(makeRequest(), route, adapters);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    completionId: "completion-1",
    created: true,
    pointsAwarded: true,
    pointsTotal: 10,
  });
  assert.deepEqual(calls.map((call) => call[0]), ["completion", "points", "audit"]);
  assert.equal(calls[0][1].lessonVersion, 3);
  assert.equal(calls[0][1].actorPrincipalId, "adult-educator");
});

test("requires idempotency key", async () => {
  const { adapters } = makeAdapters();
  const response = await recordLessonCompletion(
    makeRequest(undefined, { "idempotency-key": "" }),
    route,
    adapters,
  );
  assert.equal(response.status, 400);
});

test("rejects oversized or invalid evidence", async () => {
  const { adapters } = makeAdapters();
  const large = makeRequest({ evidence: { activity: "x".repeat(17000) } });
  assert.equal((await recordLessonCompletion(large, route, adapters)).status, 413);
  const invalid = makeRequest({ evidence: { private_payload: { role: "admin" } } });
  assert.equal((await recordLessonCompletion(invalid, route, adapters)).status, 422);
});


test("requires an explicit supervision attestation from the authenticated staff member", async () => {
  const { adapters, calls } = makeAdapters();
  const response = await recordLessonCompletion(
    makeRequest({ supervisionConfirmed: false, evidence: { activity: "worksheet" } }),
    route,
    adapters,
  );
  assert.equal(response.status, 422);
  assert.equal(calls.length, 0);
});

test("guardian cannot record a lesson completion", async () => {
  const { adapters, calls } = makeAdapters({
    loadMembershipContext: async () => ({
      ...membership,
      role: "GUARDIAN",
      guardianLinks: [{ learnerId: "learner-1", status: "verified", revokedAt: null }],
    }),
  });
  const response = await recordLessonCompletion(makeRequest(), route, adapters);
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("rejects unpublished or mismatched lesson before transaction", async () => {
  for (const changed of [
    { ...lesson, status: "draft" },
    { ...lesson, programmeId: "other-programme" },
    { ...lesson, ageBand: "13-15" },
  ]) {
    const { adapters, calls } = makeAdapters({ loadLesson: async () => changed });
    const response = await recordLessonCompletion(makeRequest(), route, adapters);
    assert.equal(response.status, 403);
    assert.equal(calls.length, 0);
  }
});

test("identity and data-service outages fail closed", async () => {
  const identity = makeAdapters({
    authenticateFortress: async () => { throw new Error("identity unavailable"); },
  });
  assert.equal((await recordLessonCompletion(makeRequest(), route, identity.adapters)).status, 503);

  const database = makeAdapters({
    loadLearner: async () => { throw new Error("database unavailable"); },
  });
  assert.equal((await recordLessonCompletion(makeRequest(), route, database.adapters)).status, 503);
});

test("does not award duplicate points on an idempotent retry", async () => {
  const { adapters, calls } = makeAdapters({
    transaction: async (work) => work({
      recordCompletionOnce: async () => ({ id: "completion-existing", created: false }),
      awardCompletionPointsOnce: async () => {
        throw new Error("must not award twice");
      },
      appendAuditEvent: async () => {
        throw new Error("must not duplicate audit event");
      },
    }),
  });
  const response = await recordLessonCompletion(makeRequest(), route, adapters);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    completionId: "completion-existing",
    created: false,
    pointsAwarded: false,
    pointsTotal: null,
  });
  assert.equal(calls.length, 0);
});


test("maps an idempotency conflict to HTTP 409 without leaking database details", async () => {
  const { adapters } = makeAdapters({
    transaction: async () => {
      const error = new Error("duplicate key value contains sensitive database detail");
      error.code = "IDEMPOTENCY_CONFLICT";
      throw error;
    },
  });
  const response = await recordLessonCompletion(makeRequest(), route, adapters);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "idempotency_conflict" });
});

test("rolls back when the points adapter returns an invalid result", async () => {
  const { adapters } = makeAdapters({
    transaction: async (work) => work({
      recordCompletionOnce: async () => ({ id: "completion-1", created: true }),
      awardCompletionPointsOnce: async () => ({ awarded: true, total: "10" }),
      appendAuditEvent: async () => assert.fail("audit must not run after invalid points result"),
    }),
  });
  const response = await recordLessonCompletion(makeRequest(), route, adapters);
  assert.equal(response.status, 503);
});

test("transaction failure returns service unavailable", async () => {
  const { adapters } = makeAdapters({
    transaction: async () => { throw new Error("transaction failed"); },
  });
  const response = await recordLessonCompletion(makeRequest(), route, adapters);
  assert.equal(response.status, 503);
});
