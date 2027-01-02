import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createServer } from "./server.js";

const owner = { user_id: "user-1", email: "owner@example.test", business_name: "IZAKHONO", plan: "owner", status: "active" };

async function withServer(verifyOwner, run) {
  const server = createServer({ verifyOwner });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try { await run("http://127.0.0.1:" + address.port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test("health route is process health only and is never cacheable", async () => {
  await withServer(async () => ({ ok: true, owner }), async base => {
    const response = await fetch(base + "/api/health");
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.dependencyCheck, "not_performed");
    assert.equal(response.headers.get("cache-control"), "no-store");
  });
});

test("owner sign-in browser assets are served with safe cache headers", async () => {
  await withServer(async () => ({ ok: true, owner }), async base => {
    const config = await fetch(base + "/auth-config.js");
    const configText = await config.text();
    assert.equal(config.status, 200);
    assert.equal(config.headers.get("cache-control"), "no-store");
    assert.match(configText, /sb_publishable_/);
    const ui = await fetch(base + "/auth-ui.js");
    const uiText = await ui.text();
    assert.equal(ui.status, 200);
    assert.match(uiText, /create_user: false/);
  });
});

test("session endpoint requires verified owner authentication", async () => {
  await withServer(async () => ({ ok: false, status: 401, code: "owner_authentication_required" }), async base => {
    const response = await fetch(base + "/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error, "owner_authentication_required");
  });
});

test("session endpoint returns only the resolved owner identity", async () => {
  await withServer(async () => ({ ok: true, owner }), async base => {
    const response = await fetch(base + "/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test" },
      body: "{}"
    });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.owner.email, owner.email);
    assert.equal(data.owner.access_token_hash, undefined);
  });
});

test("campaign generation is gated by owner identity", async () => {
  await withServer(async () => ({ ok: false, status: 401, code: "owner_authentication_required" }), async base => {
    const response = await fetch(base + "/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ brief: "Make a campaign" })
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error, "owner_authentication_required");
  });
});

test("authenticated owners can generate drafts, not publish", async () => {
  await withServer(async () => ({ ok: true, owner }), async base => {
    const response = await fetch(base + "/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test" },
      body: JSON.stringify({ brief: "Launch a school uniform campaign" })
    });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.mode, "campaign");
    assert.equal(data.engine, "IZAKHONO Creator Studio — campaign drafting template");
    assert.equal(data.published, undefined);
  });
});

test("oversized request bodies are rejected before JSON parsing", async () => {
  await withServer(async () => ({ ok: true, owner }), async base => {
    const response = await fetch(base + "/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ brief: "x".repeat(20000) })
    });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error, "payload_too_large");
  });
});

test("unsupported content types are rejected", async () => {
  await withServer(async () => ({ ok: true, owner }), async base => {
    const response = await fetch(base + "/api/generate", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "brief"
    });
    assert.equal(response.status, 415);
  });
});
