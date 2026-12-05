import test from "node:test";
import assert from "node:assert/strict";
import { createHostServer, overview, parseRequestUrl } from "../server.mjs";

test("overview remains fail-closed without a connected runtime", () => {
  const data = overview();
  assert.equal(data.product, "IZAKHONO HOST");
  assert.equal(data.runtime.connected, false);
  assert.equal(data.runtime.adapter.enabled, false);
  assert.equal(data.runtime.adapter.connected, false);
  assert.equal(data.runtime.adapter.provider, "none");
  assert.equal(data.runtime.approvedNodes, 0);
  assert.deepEqual(data.runtime.executionHosts, []);
  assert.deepEqual(data.softwareNodes.map(node => node.id), ["NODE01", "NODE02", "NODE03", "NODE04"]);
  assert.ok(data.softwareNodes.every(node => node.classification === "software-component" && node.executionHost === false));
  assert.equal(data.launch.allowed, false);
  assert.equal(data.capabilities.provisioning, false);
});

test("health endpoint distinguishes control-plane health from runtime readiness", async () => {
  const server = createHostServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "control-plane-ready");
    assert.equal(body.runtimeConnected, false);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("overview API is read-only and unknown paths return 404", async () => {
  const server = createHostServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const base = `http://127.0.0.1:${port}`;
    const overviewResponse = await fetch(`${base}/api/v1/overview`);
    assert.equal(overviewResponse.status, 200);
    assert.equal((await overviewResponse.json()).launch.allowed, false);
    const mutation = await fetch(`${base}/api/v1/overview`, { method: "POST" });
    assert.equal(mutation.status, 405);
    const missing = await fetch(`${base}/not-a-route`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("dashboard uses a fresh CSP nonce and disallows unsafe inline execution", async () => {
  const server = createHostServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/`);
    const html = await response.text();
    const csp = response.headers.get("content-security-policy") ?? "";
    const nonce = csp.match(/script-src 'nonce-([^']+)'/)?.[1];
    assert.equal(response.status, 200);
    assert.ok(nonce && nonce.length >= 20);
    assert.match(csp, /style-src 'nonce-/);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
    assert.ok(html.includes(`<script nonce="${nonce}">`));
    assert.ok(html.includes(`<style nonce="${nonce}">`));
    assert.match(csp, /frame-ancestors 'none'/);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("JSON and dashboard responses include consistent security headers", async () => {
  const server = createHostServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const api = await fetch(base + "/api/v1/overview");
    assert.equal(api.headers.get("x-content-type-options"), "nosniff");
    assert.equal(api.headers.get("x-frame-options"), "DENY");
    assert.equal(api.headers.get("referrer-policy"), "no-referrer");
    assert.equal(api.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
    assert.match(api.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    const dashboard = await fetch(base + "/");
    assert.equal(dashboard.headers.get("x-content-type-options"), "nosniff");
    assert.equal(dashboard.headers.get("x-frame-options"), "DENY");
    assert.equal(dashboard.headers.get("referrer-policy"), "no-referrer");
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("malformed request URLs are rejected safely", () => {
  assert.equal(parseRequestUrl("http://["), null);
  assert.equal(parseRequestUrl(undefined).pathname, "/");
  assert.equal(parseRequestUrl("/api/v1/overview").pathname, "/api/v1/overview");
});
