const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("control plane starts empty and rejects unauthenticated mutations", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-containers-test-"));
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, PORT: "0", IZ_DATA_DIR: dataDir, IZ_ADMIN_TOKEN: "test-admin-token", IZ_NODE_ENROLL_TOKEN: "" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => { output += chunk; });

  try {
    const deadline = Date.now() + 8000;
    let port;
    while (Date.now() < deadline && !port) {
      const match = output.match(/listening on http:\/\/0\.0\.0\.0:(\d+)/);
      if (match) port = Number(match[1]);
      else await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(port, "server should announce its assigned test port");

    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(`${base}/api/health`).then(r => r.json());
    assert.equal(health.runtime, "control-plane-only");
    assert.equal(health.readiness, "not_production");

    const privateDashboard = await fetch(`${base}/api/dashboard`);
    assert.equal(privateDashboard.status, 401, "private inventory must not be exposed without operator authentication");
    const privateImages = await fetch(`${base}/api/images`);
    assert.equal(privateImages.status, 401, "registry inventory must require operator authentication");

    const dashboard = await fetch(`${base}/api/dashboard`, { headers: { "x-iz-admin-token": "test-admin-token" } }).then(r => r.json());
    assert.deepEqual(dashboard.images, []);
    assert.deepEqual(dashboard.builds, []);
    assert.deepEqual(dashboard.nodes, []);
    assert.deepEqual(dashboard.deployments, []);
    assert.equal(dashboard.stats.criticalVulnerabilities, null);

    const build = await fetch(`${base}/api/builds`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: "test" })
    });
    assert.equal(build.status, 401, "operator mutations must reject missing credentials");

    const registration = await fetch(`${base}/api/engine/nodes/register`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "test-node" })
    });
    assert.equal(registration.status, 401, "node enrollment must fail closed without a node secret");
  } finally {
    child.kill();
    await new Promise(resolve => child.once("exit", resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
