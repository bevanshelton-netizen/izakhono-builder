import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { validateHostname, validateOrigin, validateOriginDns, validateGatewayInput, isPublicAddress, validatePolicy, evaluateRequest } from "./policy.mjs";

test("accepts public hostnames and rejects localhost", () => {
  assert.equal(validateHostname("edge.izakhono.africa"), true);
  assert.equal(validateHostname("localhost"), false);
  assert.equal(validateHostname("bad host"), false);
});

test("rejects private or credential-bearing origins", () => {
  assert.equal(validateOrigin("https://origin.example.com"), true);
  assert.equal(validateOrigin("http://127.0.0.1:8080"), false);
  assert.equal(validateOrigin("https://user:pass@example.com"), false);
  assert.equal(validateOrigin("http://192.168.1.20"), false);
  assert.equal(validateOrigin("http://[::1]:8080"), false);
});

test("rejects policy types without an enforcement implementation", () => {
  assert.equal(validatePolicy({ type: "RATE_LIMIT", config: { limit: 100, windowSeconds: 60 } }).ok, true);
  assert.equal(validatePolicy({ type: "RATE_LIMIT", config: { limit: 0, windowSeconds: 60 } }).ok, false);
  assert.equal(validatePolicy({ type: "METHODS", config: { allow: ["GET", "POST"] } }).ok, true);
  assert.equal(validatePolicy({ type: "GEO_RULES", config: { countries: ["ZA"] } }).ok, false);
});

test("blocks malicious paths and disallowed methods", () => {
  const policies = [{ type: "METHODS", enabled: true, config: { allow: ["GET"] } }];
  const method = evaluateRequest({ url: "https://shop.example.com/account", method: "POST", headers: new Headers() }, policies);
  assert.equal(method.action, "BLOCK");
  assert.ok(method.reasons.includes("METHOD_NOT_ALLOWED"));
  const traversal = evaluateRequest({ url: "https://shop.example.com/%2e%2e%2fetc/passwd", method: "GET", headers: new Headers() });
  assert.equal(traversal.action, "BLOCK");
  assert.ok(traversal.reasons.includes("MALICIOUS_REQUEST_PATTERN"));
});

test("blocks explicit IP deny rules using the trusted client IP header", () => {
  const result = evaluateRequest(
    { url: "https://shop.example.com/", method: "GET", headers: new Headers({ "x-real-ip": "8.8.4.4" }) },
    [{ type: "IP_ALLOW_DENY", enabled: true, config: { deny: ["8.8.4.4"], allow: [] } }]
  );
  assert.equal(result.action, "BLOCK");
  assert.ok(result.reasons.includes("IP_DENIED"));
});

test("rate-limit policy blocks after the configured count", () => {
  const counters = {};
  const policy = { type: "RATE_LIMIT", enabled: true, config: { limit: 2, windowSeconds: 60 }, counters };
  const request = { url: "https://shop.example.com/", method: "GET", headers: new Headers({ "x-real-ip": "198.51.100.8" }) };
  assert.equal(evaluateRequest(request, [policy], 120000).action, "ALLOW");
  assert.equal(evaluateRequest(request, [policy], 120001).action, "ALLOW");
  assert.equal(evaluateRequest(request, [policy], 120002).action, "BLOCK");
});


test("enforces the authoritative PostgreSQL rate counter value", () => {
  const policy = { type: "RATE_LIMIT", enabled: true, config: { limit: 2, windowSeconds: 60 }, currentCount: 3 };
  const request = { url: "https://shop.example.com/", method: "GET", headers: new Headers({ "x-real-ip": "198.51.100.8" }) };
  assert.equal(evaluateRequest(request, [policy], 120002).action, "BLOCK");
  assert.ok(evaluateRequest(request, [policy], 120002).reasons.includes("RATE_LIMIT_EXCEEDED"));
});

test("rejects non-public IPv4 and IPv6 ranges", () => {
  for (const address of ["0.0.0.1","10.1.2.3","100.64.0.1","127.0.0.1","169.254.1.1","172.16.0.1","192.0.2.10","192.168.1.1","198.18.0.1","198.51.100.10","203.0.113.10","224.0.0.1","240.0.0.1","::1","fc00::1","fe80::1","ff02::1","2001:db8::1","::ffff:127.0.0.1"]) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
});

test("origin DNS validation fails closed when hostname cannot resolve", async () => {
  assert.equal(await validateOriginDns("https://does-not-exist.invalid"), false);
});

test("gateway validates host, relative URI, method and trusted client IP format", () => {
  const good = validateGatewayInput({ host: "shop.example.com", uri: "/products?q=1", method: "get", ip: "203.0.113.8" });
  assert.deepEqual(good, { ok: true, host: "shop.example.com", uri: "/products?q=1", method: "GET", ip: "203.0.113.8" });
  assert.equal(validateGatewayInput({ host: "127.0.0.1", uri: "/", method: "GET", ip: "203.0.113.8" }).ok, false);
  assert.equal(validateGatewayInput({ host: "shop.example.com", uri: "//evil.example/path", method: "GET", ip: "203.0.113.8" }).ok, false);
  assert.equal(validateGatewayInput({ host: "shop.example.com", uri: "/", method: "TRACE", ip: "203.0.113.8" }).ok, false);
  assert.equal(validateGatewayInput({ host: "shop.example.com", uri: "/", method: "GET", ip: "not-an-ip" }).ok, false);
});

test("client IP policy ignores spoofable CF-Connecting-IP header", () => {
  const denied = evaluateRequest(
    { url: "https://shop.example.com/", method: "GET", headers: new Headers({ "cf-connecting-ip": "203.0.113.8", "x-real-ip": "198.51.100.9" }) },
    [{ type: "IP_ALLOW_DENY", enabled: true, config: { deny: ["198.51.100.9"], allow: [] } }]
  );
  assert.equal(denied.action, "BLOCK");
  assert.ok(denied.reasons.includes("IP_DENIED"));
});

test("PostgreSQL rate counters remain atomic under concurrent requests", { skip: !process.env.DATABASE_URL }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 12, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
  const policyId = randomUUID();
  const bucketKey = "concurrency-test:" + randomUUID();
  const timestamp = new Date().toISOString();
  try {
    await pool.query(
      "INSERT INTO edge_policies (id,domain_id,policy_type,config_json,enabled,created_at,updated_at) VALUES ($1,NULL,'RATE_LIMIT',$2::jsonb,true,$3,$3)",
      [policyId, JSON.stringify({ limit: 100, windowSeconds: 60 }), timestamp]
    );
    await Promise.all(Array.from({ length: 80 }, () => pool.query(
      "INSERT INTO edge_rate_counters (policy_id,bucket_key,request_count,updated_at) VALUES ($1,$2,1,$3) ON CONFLICT (policy_id,bucket_key) DO UPDATE SET request_count=edge_rate_counters.request_count+1,updated_at=EXCLUDED.updated_at",
      [policyId, bucketKey, timestamp]
    )));
    const result = await pool.query("SELECT request_count FROM edge_rate_counters WHERE policy_id=$1 AND bucket_key=$2", [policyId, bucketKey]);
    assert.equal(Number(result.rows[0].request_count), 80);
  } finally {
    await pool.query("DELETE FROM edge_rate_counters WHERE policy_id=$1", [policyId]).catch(() => {});
    await pool.query("DELETE FROM edge_policies WHERE id=$1", [policyId]).catch(() => {});
    await pool.end();
  }
});
