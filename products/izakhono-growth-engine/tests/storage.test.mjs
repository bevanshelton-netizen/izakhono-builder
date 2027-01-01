import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createGrowthStore } from "../storage.mjs";

test("JSON storage remains available for local development and writes atomically", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "izakhono-growth-"));
  try {
    const store = await createGrowthStore({ mode: "json", dataDir });
    await store.initialize();
    assert.deepEqual(await store.readLeads(), []);
    const lead = { id: "lead-test", campaign: "test", consent: true };
    await store.writeLeads([lead]);
    assert.deepEqual(await store.readLeads(), [lead]);
    await store.recordAuditEvent({ action: "test.created", resource_type: "lead", resource_id: lead.id });
    const audit = JSON.parse(await fs.readFile(path.join(dataDir, "audit-events.json"), "utf8"));
    assert.equal(audit.length, 1);
    assert.equal(audit[0].action, "test.created");
    assert.equal(store.mode, "json");
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("PostgreSQL mode fails closed without a database URL", async () => {
  await assert.rejects(
    () => createGrowthStore({ mode: "postgres" }),
    /DATABASE_URL is required/
  );
});

test("PostgreSQL mode refuses startup until the owned schema exists", async () => {
  const pool = {
    async query(sql) {
      if (sql === "SELECT 1") return { rows: [{ "?column?": 1 }] };
      return { rows: [{ orders: null, revenue: "growth_revenue_events", leads: "growth_leads" }] };
    }
  };
  const store = await createGrowthStore({ mode: "postgres", pool });
  await assert.rejects(() => store.initialize(), /schema is not applied/);
});

test("PostgreSQL settlement locks the order and records the sale in one transaction", async () => {
  const calls = [];
  let paid = false;
  let inserted = true;
  const order = {
    id: "ik-order-1", entity_id: "izakhono-africa", property_slug: "kora",
    offer: "Ticket", amount_minor: 25000, currency: "ZAR",
    external_transaction_id: "tx-1", paylink_id: "link-1", status: "pending"
  };
  const client = {
    async query(sql, values) {
      calls.push(sql);
      if (sql.includes("SELECT * FROM growth_payment_orders")) return { rows: [{ ...order, status: paid ? "paid" : "pending" }] };
      if (sql.startsWith("UPDATE growth_payment_orders")) { paid = true; return { rowCount: 1, rows: [] }; }
      if (sql.includes("INSERT INTO growth_revenue_events")) return { rowCount: inserted ? 1 : 0, rows: inserted ? [{ id: "rev-1" }] : [] };
      return { rowCount: 0, rows: [] };
    },
    release() {}
  };
  const pool = {
    async query(sql) {
      if (sql === "SELECT 1") return { rows: [{}] };
      return { rows: [{ orders: "growth_payment_orders", revenue: "growth_revenue_events", leads: "growth_leads" }] };
    },
    async connect() { return client; },
    async end() {}
  };
  const store = await createGrowthStore({ mode: "postgres", pool });
  await store.initialize();
  const first = await store.recordVerifiedPayment({
    externalTransactionId: "tx-1", paylinkId: "link-1", eventId: "rev-1", recordedAt: "2027-01-01T00:00:00.000Z"
  });
  assert.deepEqual(first, { found: true, duplicate: false });
  assert.ok(calls.some(sql => sql.includes("FOR UPDATE")));
  assert.ok(calls.includes("BEGIN"));
  assert.ok(calls.includes("COMMIT"));
  assert.ok(calls.some(sql => sql.includes("ON CONFLICT (entity_id, property_slug, event_type, payment_reference) DO NOTHING")));

  inserted = false;
  const second = await store.recordVerifiedPayment({
    externalTransactionId: "tx-1", paylinkId: "link-1", eventId: "rev-2", recordedAt: "2027-01-01T00:01:00.000Z"
  });
  assert.deepEqual(second, { found: true, duplicate: true });
});

test("JSON payment callback is idempotent and writes a minimal audit event", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "izakhono-payment-"));
  try {
    const store = await createGrowthStore({ mode: "json", dataDir });
    await store.writeIkOrders([{
      id: "order-1", property: "kora", offer: "Ticket", amount_minor: 12000, currency: "ZAR",
      external_transaction_id: "tx-1", paylink_id: "link-1", status: "pending"
    }]);
    const first = await store.recordVerifiedPayment({
      externalTransactionId: "tx-1", paylinkId: "link-1", eventId: "rev-1", recordedAt: "2027-01-01T00:00:00.000Z"
    });
    const second = await store.recordVerifiedPayment({
      externalTransactionId: "tx-1", paylinkId: "link-1", eventId: "rev-2", recordedAt: "2027-01-01T00:01:00.000Z"
    });
    assert.equal(first.found, true);
    assert.equal(first.duplicate, false);
    assert.equal(second.duplicate, true);
    assert.equal((await store.readRevenueEvents()).length, 1);
    const audit = JSON.parse(await fs.readFile(path.join(dataDir, "audit-events.json"), "utf8"));
    assert.equal(audit.length, 2);
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
