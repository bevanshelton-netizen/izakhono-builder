const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("control plane starts empty and rejects unauthenticated mutations", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-containers-test-"));
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, PORT: "0", IZ_DATA_DIR: dataDir, IZ_ADMIN_TOKEN: "test-admin-token", IZ_NODE_ENROLL_TOKEN: "test-enrollment-secret-32-characters-minimum" },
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
    assert.ok(port, "server should announce its assigned test port; output: " + output);

    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(`${base}/api/health`).then(r => r.json());
    assert.equal(health.runtime, "control-plane-only");
    assert.equal(health.readiness, "not_production");

    for (const route of ["/api/dashboard", "/api/images", "/api/builds", "/api/nodes", "/api/deployments"]) {
      const response = await fetch(`${base}${route}`);
      assert.equal(response.status, 401, `${route} must require operator authentication`);
    }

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
    assert.equal(registration.status, 401, "node enrollment must fail closed without an enrollment credential");

    const enrollmentHeaders = { "content-type": "application/json", "x-iz-node-token": "test-enrollment-secret-32-characters-minimum" };
    const registerA = await fetch(`${base}/api/engine/nodes/register`, {
      method: "POST", headers: enrollmentHeaders, body: JSON.stringify({ name: "node-a", region: "za" })
    });
    assert.equal(registerA.status, 201);
    const enrolledA = await registerA.json();
    assert.match(enrolledA.credential, /^[a-f0-9]{64}$/);
    assert.equal(enrolledA.node.credentialHash, undefined);

    const registerB = await fetch(`${base}/api/engine/nodes/register`, {
      method: "POST", headers: enrollmentHeaders, body: JSON.stringify({ name: "node-b", region: "za" })
    });
    const enrolledB = await registerB.json();
    const nodeAHeaders = { "content-type": "application/json", "x-iz-node-token": enrolledA.credential };
    const nodeBHeaders = { "content-type": "application/json", "x-iz-node-token": enrolledB.credential };

    const heartbeat = await fetch(`${base}/api/engine/nodes/heartbeat`, {
      method: "POST", headers: nodeAHeaders,
      body: JSON.stringify({ name: "node-b", region: "spoofed", cpu: 12 })
    });
    assert.equal(heartbeat.status, 200, "node identity must come from its credential, not request body");
    const nodesResponse = await fetch(`${base}/api/nodes`, { headers: { "x-iz-admin-token": "test-admin-token" } });
    const nodes = await nodesResponse.json();
    assert.equal(nodes.find(n => n.name === "node-a").cpu, 12);
    assert.equal(nodes.find(n => n.name === "node-b").region, "za");
    assert.equal(JSON.stringify(nodes).includes(enrolledA.credential), false, "node credentials must never appear in inventory");
    assert.equal(JSON.stringify(nodes).includes("credentialHash"), false, "credential digests must never appear in inventory");

    const duplicateEnrollment = await fetch(`${base}/api/engine/nodes/register`, {
      method: "POST", headers: enrollmentHeaders, body: JSON.stringify({ name: "node-a" })
    });
    assert.equal(duplicateEnrollment.status, 409, "enrollment secret alone must not take over an existing node");
    const unauthenticatedRotation = await fetch(`${base}/api/nodes/node-a/rotate-credential`, { method: "POST" });
    assert.equal(unauthenticatedRotation.status, 401, "credential rotation must require operator authentication");
    const rotated = await fetch(`${base}/api/nodes/node-a/rotate-credential`, {
      method: "POST", headers: { "x-iz-admin-token": "test-admin-token" }
    }).then(r => r.json());
    const revokedHeartbeat = await fetch(`${base}/api/engine/nodes/heartbeat`, {
      method: "POST", headers: nodeAHeaders, body: JSON.stringify({ cpu: 99 })
    });
    assert.equal(revokedHeartbeat.status, 401, "re-enrollment must revoke the previous node credential");
    const currentHeartbeat = await fetch(`${base}/api/engine/nodes/heartbeat`, {
      method: "POST", headers: { ...nodeAHeaders, "x-iz-node-token": rotated.credential },
      body: JSON.stringify({ cpu: 7 })
    });
    assert.equal(currentHeartbeat.status, 200, "rotated node credential should authenticate");

    const deploymentResponse = await fetch(`${base}/api/deployments`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-iz-admin-token": "test-admin-token" },
      body: JSON.stringify({ app: "node-a-workload", node: "node-a" })
    });
    assert.equal(deploymentResponse.status, 202);
    const scheduled = await deploymentResponse.json();
    const workloadId = scheduled.workload.id;
    const crossNodeUpdate = await fetch(`${base}/api/engine/workloads/${workloadId}/status`, {
      method: "POST", headers: nodeBHeaders, body: JSON.stringify({ status: "succeeded" })
    });
    assert.equal(crossNodeUpdate.status, 403, "a different node must not update another node's workload");

    const nodeAClaim = await fetch(`${base}/api/engine/workloads/next?node=node-b`, {
      headers: { "x-iz-node-token": rotated.credential }
    }).then(r => r.json());
    assert.equal(nodeAClaim.workload.id, workloadId, "node identity must scope claims regardless of query parameters");
    const nodeAUpdate = await fetch(`${base}/api/engine/workloads/${workloadId}/status`, {
      method: "POST", headers: { ...nodeAHeaders, "x-iz-node-token": rotated.credential },
      body: JSON.stringify({ status: "running" })
    });
    assert.equal(nodeAUpdate.status, 200, "assigned node should be allowed to update its workload");
    const unauthenticatedClaim = await fetch(`${base}/api/engine/workloads/next?node=node-b`);
    assert.equal(unauthenticatedClaim.status, 401, "workload polling must require a node credential");

    const auditUnauth = await fetch(`${base}/api/audit/status`);
    assert.equal(auditUnauth.status, 401, "audit integrity status must require operator authentication");
    const auditStatus = await fetch(`${base}/api/audit/status`, {
      headers: { "x-iz-admin-token": "test-admin-token" }
    }).then(r => r.json());
    assert.equal(auditStatus.ok, true);
    assert.ok(auditStatus.entries >= 4, "node enrollment, workload claim/status and deployment should be audited");

    // Corrupt the audit chain: state-changing operator requests must fail closed.
    fs.appendFileSync(path.join(dataDir, "audit.jsonl"), '{"tampered":true}\\n');
    const blockedBuild = await fetch(`${base}/api/builds`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-iz-admin-token": "test-admin-token" },
      body: JSON.stringify({ project: "must-not-queue" })
    });
    assert.equal(blockedBuild.status, 503, "mutations must be blocked when audit integrity cannot be verified");
    assert.deepEqual((await fetch(`${base}/api/builds`, {
      headers: { "x-iz-admin-token": "test-admin-token" }
    }).then(r => r.json())), [], "blocked mutation must not change build state");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await new Promise(resolve => child.once("exit", resolve));
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
