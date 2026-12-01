const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { selectNode } = require("./engine/scheduler");
const { loadState, saveState } = require("./lib/store");
const { appendAudit, verifyAuditFile } = require("./lib/audit");

function audit(event) {
  try {
    return appendAudit({ ...event, outcome: event.outcome || "mutation_attempted" });
  } catch (cause) {
    const error = new Error("audit_unavailable");
    error.code = "AUDIT_UNAVAILABLE";
    error.cause = cause;
    console.error("IZAKHONO audit write failed:", cause.message);
    throw error;
  }
}

function mutationErrorStatus(error) {
  return error && error.code === "AUDIT_UNAVAILABLE" ? 503 : 400;
}

const PORT = Number(process.env.PORT || 8080);
const publicDir = path.join(__dirname, "public");

// Start from verified empty state. Never fabricate nodes, builds, images or deployments.
const seedState = {
  images: [],
  builds: [],
  nodes: [],
  workloads: [],
  deployments: []
};

const state = loadState(seedState);

// Purge only the exact historical demo fixtures from older local state files.
const demoImageNames = new Set(["izakhono/allegro-web", "izakhono/kora-network", "izakhono/faisready"]);
const demoBuildIds = new Set(["BLD-1040", "BLD-1041", "BLD-1042"]);
const demoNodeNames = new Set(["ISN-01", "ISN-EDGE-01"]);
state.images = state.images.filter(x => !demoImageNames.has(x.name));
state.builds = state.builds.filter(x => !demoBuildIds.has(x.id));
state.nodes = state.nodes.filter(x => !demoNodeNames.has(x.name));
state.deployments = state.deployments.filter(x => !(["Allegro", "KORA"].includes(x.app) && String(x.url || "").endsWith(".local")));
const remainingDeploymentIds = new Set(state.deployments.map(x => x.id));
state.workloads = state.workloads.filter(x => !x.deploymentId || remainingDeploymentIds.has(x.deploymentId));

function isFreshNode(node) {
  const lastSeen = Date.parse(node.lastSeen || "");
  return node.status === "online" && Number.isFinite(lastSeen) && Date.now() - lastSeen < 90_000;
}

function persist(){ saveState(state); }

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store"
  });
  res.end(data);
}

function serveStatic(req, res) {
  let requestPath = req.url.split("?")[0];
  if (requestPath === "/") requestPath = "/index.html";
  const filePath = path.normalize(path.join(publicDir, requestPath));
  if (!filePath.startsWith(publicDir)) return json(res, 403, { error: "forbidden" });
  fs.readFile(filePath, (err, data) => {
    if (err) return json(res, 404, { error: "not_found" });
    const ext = path.extname(filePath);
    const type = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png"
    }[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    res.end(data);
  });
}

function collect(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", c => {
      body += c;
      if (body.length > 1_000_000) reject(new Error("payload_too_large"));
    });
    req.on("end", () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch { reject(new Error("invalid_json")); }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const adminToken = process.env.IZ_ADMIN_TOKEN || "";
  const operatorAuth = () => {
    if (!adminToken) return { ok:false, status:503, error:"operator_auth_not_configured" };
    const supplied = req.headers["x-iz-admin-token"];
    if (typeof supplied !== "string") return { ok:false, status:401, error:"invalid_operator_token" };
    const expected = Buffer.from(adminToken);
    const candidate = Buffer.from(supplied);
    if (expected.length !== candidate.length || !crypto.timingSafeEqual(expected, candidate)) return { ok:false, status:401, error:"invalid_operator_token" };
    return { ok:true };
  };

  if (req.method === "GET" && url.pathname === "/api/health") {
    return json(res, 200, { ok: true, service: "izakhono-containers", version: "0.1.0", runtime: "control-plane-only", readiness: "not_production", verifiedNodes: state.nodes.filter(isFreshNode).length });
  }
  const protectedReadRoutes = new Set(["/api/dashboard", "/api/images", "/api/builds", "/api/nodes", "/api/deployments", "/api/audit/status"]);
  if (req.method === "GET" && protectedReadRoutes.has(url.pathname)) {
    const auth = operatorAuth();
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
  }

  if (req.method === "GET" && url.pathname === "/api/audit/status") {
    const integrity = verifyAuditFile();
    return json(res, integrity.ok ? 200 : 503, { ok: integrity.ok, entries: integrity.entries, lastHash: integrity.lastHash || null, error: integrity.reason || null });
  }

  if (req.method === "GET" && url.pathname === "/api/dashboard") {
    return json(res, 200, {
      stats: {
        repositories: state.images.length,
        activeDeployments: state.deployments.filter(x => x.status === "running").length,
        healthyNodes: state.nodes.filter(isFreshNode).length,
        criticalVulnerabilities: null
      },
      images: state.images,
      builds: state.builds,
      nodes: state.nodes.map(({ credentialHash, ...node }) => node),
      deployments: state.deployments
    });
  }
  if (req.method === "GET" && url.pathname === "/api/images") return json(res, 200, state.images);
  if (req.method === "GET" && url.pathname === "/api/builds") return json(res, 200, state.builds);
  if (req.method === "GET" && url.pathname === "/api/nodes") return json(res, 200, state.nodes.map(({ credentialHash, ...node }) => node));
  if (req.method === "GET" && url.pathname === "/api/deployments") return json(res, 200, state.deployments);

  const nodeToken = req.headers["x-iz-node-token"];
  const enrollmentToken = process.env.IZ_NODE_ENROLL_TOKEN || "";
  const enrollmentAuth = () => {
    if (enrollmentToken.length < 32 || typeof nodeToken !== "string") return false;
    const expected = Buffer.from(enrollmentToken);
    const supplied = Buffer.from(nodeToken);
    return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
  };
  const authenticateNode = () => {
    if (typeof nodeToken !== "string" || nodeToken.length < 32) return null;
    const digest = crypto.createHash("sha256").update(nodeToken).digest();
    return state.nodes.find(node => {
      if (typeof node.credentialHash !== "string" || !/^[a-f0-9]{64}$/.test(node.credentialHash)) return false;
      const stored = Buffer.from(node.credentialHash, "hex");
      return stored.length === digest.length && crypto.timingSafeEqual(stored, digest);
    }) || null;
  };

  if (req.method === "POST" && /^\/api\/nodes\/[^/]+\/rotate-credential$/.test(url.pathname)) {
    const auth = operatorAuth();
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
    const name = decodeURIComponent(url.pathname.split("/")[3]);
    const node = state.nodes.find(n => n.name === name);
    if (!node) return json(res, 404, { error: "node_not_found" });
    try {
      const credential = crypto.randomBytes(32).toString("hex");
      audit({ actor: "operator", action: "node.credential.rotate", target: node.name });
      node.credentialHash = crypto.createHash("sha256").update(credential).digest("hex");
      node.status = "offline";
      node.lastSeen = null;
      persist();
      return json(res, 200, { ok: true, node: (({ credentialHash, ...safeNode }) => safeNode)(node), credential });
    } catch (error) {
      return json(res, mutationErrorStatus(error), { error: error.code === "AUDIT_UNAVAILABLE" ? "audit_unavailable_mutation_blocked" : "mutation_persistence_failed" });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/engine/nodes/register") {
    if (!enrollmentAuth()) return json(res, 401, { error: "invalid_enrollment_token" });
    try {
      const body = await collect(req);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name || name.length > 100) return json(res, 400, { error: "valid_node_name_required" });
      let node = state.nodes.find(n => n.name === name);
      if (node && node.credentialHash) return json(res, 409, { error: "node_already_enrolled_use_operator_rotation" });
      audit({ actor: "enrollment", action: "node.credential.enroll", target: name });
      const credential = crypto.randomBytes(32).toString("hex");
      if (!node) {
        node = { name, region: body.region || "unknown", status: "online", cpu: 0, memory: 0, workloads: 0 };
        state.nodes.push(node);
      }
      node.status = "online";
      node.region = body.region || node.region;
      node.lastSeen = new Date().toISOString();
      // Store only a one-way digest. Re-registration rotates and revokes the prior credential.
      node.credentialHash = crypto.createHash("sha256").update(credential).digest("hex");
      persist();
      return json(res, 201, { ok: true, node: (({ credentialHash, ...safeNode }) => safeNode)(node), credential });
    } catch (e) { return json(res, mutationErrorStatus(e), { error: e.code === "AUDIT_UNAVAILABLE" ? "audit_unavailable_mutation_blocked" : e.message }); }
  }

  if (req.method === "POST" && url.pathname === "/api/engine/nodes/heartbeat") {
    const node = authenticateNode();
    if (!node) return json(res, 401, { error: "invalid_node_credential" });
    try {
      const body = await collect(req);
      audit({ actor: node.name, action: "node.heartbeat", target: node.name });
      node.status = "online";
      node.region = body.region || node.region;
      node.cpu = Number(body.cpu || 0);
      node.memory = Number(body.memory || 0);
      node.workloads = Number(body.workloads || 0);
      node.lastSeen = new Date().toISOString();
      persist();
      const { credentialHash, ...safeNode } = node;
      return json(res, 200, { ok: true, node: safeNode });
    } catch (e) { return json(res, mutationErrorStatus(e), { error: e.code === "AUDIT_UNAVAILABLE" ? "audit_unavailable_mutation_blocked" : e.message }); }
  }

  if (req.method === "GET" && url.pathname === "/api/engine/workloads/next") {
    const node = authenticateNode();
    if (!node) return json(res, 401, { error: "invalid_node_credential" });
    const workload = state.workloads.find(w => w.node === node.name && w.status === "queued") || null;
    if (workload) {
      try { audit({ actor: node.name, action: "workload.claim", target: workload.id }); }
      catch { return json(res, 503, { error: "audit_unavailable_mutation_blocked" }); }
      workload.status = "claimed";
      workload.claimedAt = new Date().toISOString();
      persist();
    }
    return json(res, 200, { workload });
  }

  if (req.method === "POST" && /^\/api\/engine\/workloads\/[^/]+\/status$/.test(url.pathname)) {
    const node = authenticateNode();
    if (!node) return json(res, 401, { error: "invalid_node_credential" });
    try {
      const id = url.pathname.split("/")[4];
      const body = await collect(req);
      const workload = state.workloads.find(w => w.id === id);
      if (!workload) return json(res, 404, { error: "workload_not_found" });
      if (workload.node !== node.name) return json(res, 403, { error: "workload_not_assigned_to_node" });
      const allowedStatuses = new Set(["queued", "claimed", "running", "succeeded", "failed"]);
      if (body.status && !allowedStatuses.has(body.status)) return json(res, 400, { error: "invalid_workload_status" });
      audit({ actor: node.name, action: "workload.status." + (body.status || workload.status), target: workload.id });
      workload.status = body.status || workload.status;
      workload.containerId = body.containerId || workload.containerId;
      workload.containerName = body.containerName || workload.containerName;
      workload.error = body.error || null;
      workload.updatedAt = new Date().toISOString();
      const deployment = state.deployments.find(d => d.id === workload.deploymentId);
      if (deployment) deployment.status = workload.status;
      persist();
      return json(res, 200, { ok: true, workload });
    } catch (e) { return json(res, mutationErrorStatus(e), { error: e.code === "AUDIT_UNAVAILABLE" ? "audit_unavailable_mutation_blocked" : e.message }); }
  }

  if (req.method === "POST" && url.pathname === "/api/builds") {
    const auth = operatorAuth();
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
    try {
      const body = await collect(req);
      const build = {
        id: "BLD-" + Math.floor(1000 + Math.random() * 9000),
        project: body.project || "new-project",
        status: "queued",
        duration: "—",
        commit: body.commit || "main"
      };
      audit({ actor: "operator", action: "build.queued", target: build.id });
      state.builds.unshift(build);
      persist();
      return json(res, 202, { message: "Build accepted by IZAKHONO Build Cloud", build });
    } catch (e) { return json(res, mutationErrorStatus(e), { error: e.code === "AUDIT_UNAVAILABLE" ? "audit_unavailable_mutation_blocked" : e.message }); }
  }

  if (req.method === "POST" && url.pathname === "/api/deployments") {
    const auth = operatorAuth();
    if (!auth.ok) return json(res, auth.status, { error: auth.error });
    try {
      const body = await collect(req);
      const targetNode = selectNode(state.nodes, body.node || null);
      const deployment = {
        id: crypto.randomUUID(),
        app: body.app || "New App",
        image: body.image || "izakhono/app:latest",
        node: targetNode.name,
        status: "queued",
        url: body.url || null,
        createdAt: new Date().toISOString()
      };
      const workload = {
        id: crypto.randomUUID(),
        deploymentId: deployment.id,
        app: deployment.app,
        image: deployment.image,
        node: targetNode.name,
        port: body.port ? Number(body.port) : null,
        status: "queued",
        createdAt: new Date().toISOString()
      };
      audit({ actor: "operator", action: "deployment.queued", target: deployment.id });
      state.deployments.unshift(deployment);
      state.workloads.unshift(workload);
      persist();
      return json(res, 202, { message: "Deployment scheduled on IZAKHONO Engine", deployment, workload });
    } catch (e) { return json(res, mutationErrorStatus(e), { error: e.code === "AUDIT_UNAVAILABLE" ? "audit_unavailable_mutation_blocked" : e.message }); }
  }

  if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "api_route_not_found" });
  serveStatic(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  const address = server.address();
  console.log(`IZAKHONO Containers listening on http://0.0.0.0:${address.port}`);
});
