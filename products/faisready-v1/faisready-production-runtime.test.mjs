import test from "node:test";
import assert from "node:assert/strict";
import { createFaisReadyProductionRuntime } from "./faisready-production-runtime.mjs";

const env = {
  FAISREADY_ACTIVATION_PEPPER: "a".repeat(48),
  FAISREADY_EMAIL_RATE_PEPPER: "b".repeat(48),
  FAISREADY_MAIL_API_URL: "https://mail.izakhono.co.za",
  FAISREADY_MAIL_API_TOKEN: "test-token",
  FAISREADY_MAIL_FROM: "learners@faisready.co.za",
  FAISREADY_ACTIVATION_URL: "https://faisready.co.za/activate",
};

test("production runtime requires an injected durable PostgreSQL pool", () => {
  assert.throws(() => createFaisReadyProductionRuntime({ env }), /PostgreSQL pool/);
});

test("production runtime fails closed when any required secret or endpoint is absent", () => {
  assert.throws(() => createFaisReadyProductionRuntime({
    db: { query: async () => ({ rows: [] }) },
    env: { ...env, FAISREADY_MAIL_API_TOKEN: "" },
  }), /FAISREADY_MAIL_API_TOKEN/);
});

test("production runtime wires PostgreSQL, mail API and fulfilment without opening connections", () => {
  const db = { query: async () => ({ rows: [] }) };
  const fetchImpl = async () => { throw new Error("network should not be used during construction"); };
  const runtime = createFaisReadyProductionRuntime({ db, env, fetchImpl });
  assert.equal(typeof runtime.fulfillment.issueAfterVerifiedPayment, "function");
  assert.equal(typeof runtime.store.createPendingEntitlement, "function");
  assert.equal(typeof runtime.notifier.sendCourseAccess, "function");
  assert.equal(Object.isFrozen(runtime), true);
});
