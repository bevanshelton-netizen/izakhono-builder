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
