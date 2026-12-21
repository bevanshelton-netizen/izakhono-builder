import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createHostServer } from "../server.mjs";

const secret = "operator-test-secret-long-enough-for-hmac-validation-32bytes";
function signedToken(role = "viewer") {
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({
    iss: "izakhono-host",
    aud: "izakhono-host-control-plane",
    sub: "route-test-operator",
    role,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 600
  });
  const signature = createHmac("sha256", secret).update(header + "." + payload).digest("base64url");
  return header + "." + payload + "." + signature;
}

async function withServer(run) {
  const server = createHostServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test("operator diagnostics fails closed when auth is not configured", async () => {
  const previous = process.env.HOST_OPERATOR_JWT_SECRET;
  delete process.env.HOST_OPERATOR_JWT_SECRET;
  try {
    await withServer(async base => {
      const response = await fetch(base + "/api/v1/operator/diagnostics");
      assert.equal(response.status, 503);
      assert.equal((await response.json()).error, "operator-auth-not-configured");
    });
  } finally {
    if (previous === undefined) delete process.env.HOST_OPERATOR_JWT_SECRET;
    else process.env.HOST_OPERATOR_JWT_SECRET = previous;
  }
});

test("operator diagnostics requires a valid bearer and returns read-only status", async () => {
  const previous = process.env.HOST_OPERATOR_JWT_SECRET;
  process.env.HOST_OPERATOR_JWT_SECRET = secret;
  try {
    await withServer(async base => {
      const denied = await fetch(base + "/api/v1/operator/diagnostics", {
        headers: { authorization: "Bearer not-a-token" }
      });
      assert.equal(denied.status, 401);
      const allowed = await fetch(base + "/api/v1/operator/diagnostics", {
        headers: { authorization: "Bearer " + signedToken("viewer") }
      });
      assert.equal(allowed.status, 200);
      const data = await allowed.json();
      assert.equal(data.operator.role, "viewer");
      assert.equal(data.provisioningEnabled, false);
      assert.equal(data.launchAllowed, false);
    });
  } finally {
    if (previous === undefined) delete process.env.HOST_OPERATOR_JWT_SECRET;
    else process.env.HOST_OPERATOR_JWT_SECRET = previous;
  }
});

test("operator diagnostics throttles repeated failed authentication attempts", async () => {
  const previous = process.env.HOST_OPERATOR_JWT_SECRET;
  process.env.HOST_OPERATOR_JWT_SECRET = secret;
  try {
    await withServer(async base => {
      let last;
      for (let attempt = 0; attempt < 13; attempt += 1) {
        last = await fetch(base + "/api/v1/operator/diagnostics", {
          headers: { authorization: "Bearer invalid-token" }
        });
      }
      assert.equal(last.status, 429);
      assert.equal(last.headers.get("retry-after"), "60");
      assert.equal((await last.json()).error, "too-many-auth-attempts");
    });
  } finally {
    if (previous === undefined) delete process.env.HOST_OPERATOR_JWT_SECRET;
    else process.env.HOST_OPERATOR_JWT_SECRET = previous;
  }
});
