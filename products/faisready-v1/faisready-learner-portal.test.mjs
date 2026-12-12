import test from "node:test";
import assert from "node:assert/strict";
import { FaisReadyLearnerPortal, FileSystemFaisReadyCourseStore } from "./faisready-learner-portal.mjs";

function fixture({ allowed = true, role = "learner" } = {}) {
  const calls = [];
  const auth = {
    async resolveSession(token) {
      calls.push({ token });
      return token === "valid-token"
        ? { id: "core-user-1", email: "learner@example.org", user_metadata: { role, platform: "faisready" } }
        : null;
    },
  };
  const fulfillment = { async activate(input) { calls.push(input); return { activated: true }; } };
  const store = {
    async hasActiveEntitlement(userId, courseId) { calls.push({ userId, courseId }); return allowed; },
    async listActiveCourses(userId) { return [{ course_id: "RE5", course_name: "RE5 Complete Preparation" }]; },
  };
  const courseStore = { async getCourseAsset(courseId) { return { body: Buffer.from("private course"), contentType: "application/pdf", filename: "RE5.pdf" }; } };
  return { portal: new FaisReadyLearnerPortal({ auth, fulfillment, store, courseStore }), calls };
}

test("activation binds the one-time code to the authenticated Core learner ID and email", async () => {
  const { portal, calls } = fixture();
  const result = await portal.activate({ accessToken: "valid-token", activationCode: "123456789012" });
  assert.deepEqual(result, { activated: true });
  assert.equal(calls[1].email, "learner@example.org");
  assert.equal(calls[1].learnerUserId, "core-user-1");
});

test("unauthenticated and non-learner Core accounts cannot activate or read courses", async () => {
  const unauth = fixture();
  await assert.rejects(() => unauth.portal.activate({ accessToken: "bad", activationCode: "123456789012" }), error => error.status === 401);
  const wrongRole = fixture({ role: "owner" });
  await assert.rejects(() => wrongRole.portal.listCourses({ accessToken: "valid-token" }), error => error.status === 403);
});

test("course content is returned only after an active entitlement check", async () => {
  const allowed = fixture({ allowed: true });
  const asset = await allowed.portal.getCourseAsset({ accessToken: "valid-token", courseId: "RE5" });
  assert.equal(asset.body.toString(), "private course");
  assert.deepEqual(allowed.calls[1], { userId: "core-user-1", courseId: "RE5" });
  const blocked = fixture({ allowed: false });
  await assert.rejects(() => blocked.portal.getCourseAsset({ accessToken: "valid-token", courseId: "RE5" }), error => error.status === 403);
});

test("course file store rejects path traversal and does not expose unlisted material", async () => {
  const store = new FileSystemFaisReadyCourseStore({
    root: "/private/faisready",
    manifest: { RE5: { path: "../public/RE5.pdf", contentType: "application/pdf" } },
  });
  await assert.rejects(() => store.getCourseAsset("RE5"), error => error.status === 400);
  await assert.rejects(() => store.getCourseAsset("RE1"), error => error.status === 503);
});
