import test from "node:test";
import assert from "node:assert/strict";
import { filterProxyHeaders } from "./proxy-handler.mjs";

test("proxy strips hop-by-hop and client-supplied internal forwarding headers", () => {
  const result = filterProxyHeaders({
    host: "customer.example",
    connection: "keep-alive, x-remove-me",
    "x-remove-me": "bad",
    "x-edge-admin": "forged",
    "x-real-ip": "203.0.113.10",
    "x-forwarded-for": "198.51.100.9",
    forwarded: "for=198.51.100.9",
    "content-type": "application/json",
    "user-agent": "test"
  });
  assert.equal(result.host, undefined);
  assert.equal(result.connection, undefined);
  assert.equal(result["x-remove-me"], undefined);
  assert.equal(result["x-edge-admin"], undefined);
  assert.equal(result["x-real-ip"], undefined);
  assert.equal(result["x-forwarded-for"], undefined);
  assert.equal(result.forwarded, undefined);
  assert.equal(result["content-type"], "application/json");
  assert.equal(result["user-agent"], "test");
});

test("proxy response filtering removes hop-by-hop response headers", () => {
  const result = filterProxyHeaders({
    connection: "close",
    "transfer-encoding": "chunked",
    "content-type": "text/plain",
    "cache-control": "no-store"
  }, { response: true });
  assert.equal(result.connection, undefined);
  assert.equal(result["transfer-encoding"], undefined);
  assert.equal(result["content-type"], "text/plain");
  assert.equal(result["cache-control"], "no-store");
});
