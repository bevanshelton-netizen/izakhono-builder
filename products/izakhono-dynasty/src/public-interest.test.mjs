import test from "node:test";
import assert from "node:assert/strict";
import { dynastyInterestRoute } from "./public-interest.mjs";

function mockDb() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async run() { return { success: true }; },
            async all() { return { results: [{ id: "dyn_test", name: "Demo" }] }; },
          };
        },
        async run() { calls.push({ sql, values: [] }); return { success: true }; },
        async all() { return { results: [{ id: "dyn_test", name: "Demo" }] }; },
      };
    },
  };
}
function request(body, method = "POST") {
  return new Request("https://pilot.example/api/public/dynasty-interest", {
    method,
    headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.10" },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}
const valid = {
  name: "Alex Example",
  organization: "Example Holdings",
  email: "alex@example.com",
  phone: "",
  interest_type: "family-office",
  message: "Please arrange a private briefing.",
  consent: true,
  website: "",
};

test("accepts a consented enquiry and stores only contact/interest data", async () => {
  const DB = mockDb();
  const res = await dynastyInterestRoute(request(valid), { DB }, new URL("https://pilot.example/api/public/dynasty-interest"), async () => false);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).ok, true);
  assert.match(DB.calls[0].sql, /CREATE TABLE IF NOT EXISTS dynasty_interest_leads/);
  assert.match(DB.calls[1].sql, /INSERT INTO dynasty_interest_leads/);
  assert.equal(DB.calls[1].values[3], "alex@example.com");
  assert.doesNotMatch(DB.calls[1].sql, /net_worth|asset_value|account_number/);
});

test("rejects missing consent and malformed email", async () => {
  const DB = mockDb();
  const noConsent = await dynastyInterestRoute(request({ ...valid, consent: false }), { DB }, new URL("https://pilot.example/api/public/dynasty-interest"), async () => false);
  assert.equal(noConsent.status, 400);
  const badEmail = await dynastyInterestRoute(request({ ...valid, email: "not-an-email" }), { DB }, new URL("https://pilot.example/api/public/dynasty-interest"), async () => false);
  assert.equal(badEmail.status, 400);
});

test("owner lead list requires owner authorisation", async () => {
  const DB = mockDb();
  const req = new Request("https://pilot.example/api/owner/dynasty-interest");
  const denied = await dynastyInterestRoute(req, { DB }, new URL(req.url), async () => false);
  assert.equal(denied.status, 401);
  const allowed = await dynastyInterestRoute(req, { DB }, new URL(req.url), async () => true);
  assert.equal(allowed.status, 200);
});

test("honeypot submissions are accepted without being stored", async () => {
  const DB = mockDb();
  const res = await dynastyInterestRoute(request({ ...valid, website: "bot-filled" }), { DB }, new URL("https://pilot.example/api/public/dynasty-interest"), async () => false);
  assert.equal(res.status, 202);
  assert.equal(DB.calls.length, 0);
});
