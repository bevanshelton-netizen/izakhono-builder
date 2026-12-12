import test from "node:test";
import assert from "node:assert/strict";
import { FaisReadyMailNotifier } from "./faisready-mail-notifier.mjs";

function response(status, body) {
  return { status, ok: status >= 200 && status < 300, async json() { return body; } };
}
function notifier(fetchImpl, extra = {}) {
  return new FaisReadyMailNotifier({
    apiUrl: "https://mail.izakhono.co.za",
    token: "test-token",
    from: "learners@faisready.co.za",
    activationUrl: "https://faisready.co.za/activate",
    fetchImpl,
    sleep: async () => {},
    pollIntervalMs: 100,
    timeoutMs: 500,
    ...extra,
  });
}

test("waits for SMTP acceptance instead of treating queued API response as sent", async () => {
  const calls = [];
  let polls = 0;
  const mail = notifier(async (url, options) => {
    calls.push({ url, options });
    if (options.method === "POST") return response(202, { message_id: "mail-123", status: "queued" });
    polls += 1;
    return response(200, { message_id: "mail-123", status: polls === 1 ? "queued" : "accepted" });
  });
  const result = await mail.sendCourseAccess({
    to: "learner@example.org",
    courseName: "RE5 Complete Preparation",
    activationCode: "123456789012",
    expiresAt: "2026-12-11T08:00:00.000Z",
    idempotencyKey: "faisready:ent_1:access-v1",
  });
  assert.deepEqual(result, { accepted: true, messageId: "mail-123" });
  assert.equal(calls.length, 3);
  assert.equal(calls[0].options.headers["idempotency-key"], "faisready:ent_1:access-v1");
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.to, ["learner@example.org"]);
  assert.match(body.text, /123456789012/);
  assert.equal(body.kind, "transactional");
  assert.match(calls[1].url, /mail-123\/status$/);
});

test("permanent SMTP rejection is definitive and eligible for owner recovery", async () => {
  const mail = notifier(async (url, options) => options.method === "POST"
    ? response(202, { message_id: "mail-456" })
    : response(200, { message_id: "mail-456", status: "bounced" }));
  await assert.rejects(
    () => mail.sendCourseAccess({
      to: "learner@example.org", courseName: "RE5", activationCode: "123456789012",
      expiresAt: "2026-12-11T08:00:00.000Z", idempotencyKey: "faisready:ent_2:access-v1",
    }),
    error => error.definitive === true && error.messageId === "mail-456",
  );
});

test("queued mail timeout remains ambiguous and must not rotate the learner code", async () => {
  let now = 0;
  const mail = notifier(async (url, options) => options.method === "POST"
    ? response(202, { message_id: "mail-789" })
    : response(200, { message_id: "mail-789", status: "queued" }), {
      clock: () => now,
      sleep: async ms => { now += ms; },
      timeoutMs: 200,
      pollIntervalMs: 100,
    });
  await assert.rejects(
    () => mail.sendCourseAccess({
      to: "learner@example.org", courseName: "RE5", activationCode: "123456789012",
      expiresAt: "2026-12-11T08:00:00.000Z", idempotencyKey: "faisready:ent_3:access-v1",
    }),
    error => error.definitive !== true && error.messageId === "mail-789",
  );
});

test("rejects non-HTTPS production mail endpoints", () => {
  assert.throws(() => new FaisReadyMailNotifier({
    apiUrl: "http://mail.internal",
    token: "test-token",
    from: "learners@faisready.co.za",
    activationUrl: "https://faisready.co.za/activate",
  }), /HTTPS/);
});
