import test from "node:test";
import assert from "node:assert/strict";
import { FaisReadyCoreLearnerAuth } from "./faisready-core-learner-auth.mjs";

function response(status, body) {
  return { status, ok: status >= 200 && status < 300, async json() { return body; } };
}

test("signup and signin use the dedicated learner project and role metadata", async () => {
  const calls = [];
  const auth = new FaisReadyCoreLearnerAuth({
    coreUrl: "http://izakhono-core:8787/",
    projectKey: "server-only-project-key",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return response(201, { access_token: "access", refresh_token: "refresh" });
    },
  });
  await auth.signup({ email: "learner@example.org", password: "Long-learner-password-2026!" });
  await auth.signin({ email: "learner@example.org", password: "Long-learner-password-2026!" });
  assert.match(calls[0].url, /faisready-learners\\/signup$/);
  assert.equal(calls[0].options.headers["x-project-key"], "server-only-project-key");
  assert.deepEqual(JSON.parse(calls[0].options.body).user_metadata, { role: "learner", platform: "faisready" });
  assert.match(calls[1].url, /faisready-learners\\/signin$/);
});

test("session resolution returns the Core user identity and rejects invalid sessions", async () => {
  let status = 200;
  const auth = new FaisReadyCoreLearnerAuth({
    coreUrl: "http://izakhono-core:8787",
    projectKey: "server-key",
    fetchImpl: async () => response(status, status === 200
      ? { id: "core-user-1", email: "learner@example.org", user_metadata: { role: "learner", platform: "faisready" } }
      : { error: "invalid" }),
  });
  assert.equal((await auth.resolveSession("valid-token")).id, "core-user-1");
  status = 401;
  assert.equal(await auth.resolveSession("expired-token"), null);
  assert.equal(await auth.resolveSession(""), null);
});
