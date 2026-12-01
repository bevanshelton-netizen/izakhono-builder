#!/usr/bin/env node
const http = require("http");
const https = require("https");
const { execFile } = require("child_process");

const CONTROL = process.env.IZ_CONTROL_URL || "http://127.0.0.1:8080";
const NODE_NAME = process.env.IZ_NODE_NAME || require("os").hostname();
const REGION = process.env.IZ_NODE_REGION || "unknown";
const ENROLL_TOKEN = process.env.IZ_NODE_ENROLL_TOKEN || "";
const CREDENTIAL_FILE = process.env.IZ_NODE_CREDENTIAL_FILE || require("path").join(require("os").homedir(), ".config", "izakhono-engine", "node-credential");
const INTERVAL = Number(process.env.IZ_AGENT_INTERVAL_MS || 5000);
let NODE_CREDENTIAL = "";

function loadCredential() {
  try {
    const token = require("fs").readFileSync(CREDENTIAL_FILE, "utf8").trim();
    return /^[a-f0-9]{64}$/.test(token) ? token : "";
  } catch { return ""; }
}

function saveCredential(token) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("invalid_node_credential_received");
  const fs = require("fs");
  const path = require("path");
  fs.mkdirSync(path.dirname(CREDENTIAL_FILE), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(path.dirname(CREDENTIAL_FILE), 0o700); } catch {}
  // Use an exclusive, unpredictable temporary file so a pre-created symlink
  // or stale path cannot redirect credential writes.
  const temporary = CREDENTIAL_FILE + "." + require("crypto").randomBytes(12).toString("hex") + ".tmp";
  let fd;
  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(fd, token + "\n", "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, CREDENTIAL_FILE);
    fs.chmodSync(CREDENTIAL_FILE, 0o600);
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

function request(method, pathname, body, authToken = NODE_CREDENTIAL) {
  return new Promise((resolve, reject) => {
    const target = new URL(pathname, CONTROL);
    const loopback = new Set(["localhost", "127.0.0.1", "::1"]);
    if (target.protocol !== "https:" && !(target.protocol === "http:" && loopback.has(target.hostname))) {
      return reject(new Error("https_required_for_remote_control_plane"));
    }
    const lib = target.protocol === "https:" ? https : http;
    const data = body ? JSON.stringify(body) : "";
    const req = lib.request(target, {
      method,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(data),
        ...(authToken ? { "x-iz-node-token": authToken } : {})
      }
    }, res => {
      let out = "";
      res.on("data", c => out += c);
      res.on("end", () => {
        try {
          const parsed = out ? JSON.parse(out) : {};
          if (res.statusCode >= 400) return reject(new Error(parsed.error || "control_plane_error"));
          resolve(parsed);
        } catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function docker(args) {
  return new Promise((resolve, reject) => {
    execFile("docker", args, { timeout: 120000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(stdout.trim());
    });
  });
}

async function metrics() {
  const os = require("os");
  const total = os.totalmem();
  const free = os.freemem();
  const cpus = os.cpus();
  const load = os.loadavg()[0];
  const cpu = Math.max(0, Math.min(100, Math.round((load / Math.max(1, cpus.length)) * 100)));
  const memory = Math.round(((total - free) / total) * 100);
  let workloads = 0;
  try {
    const ids = await docker(["ps","-q"]);
    workloads = ids ? ids.split(/\r?\n/).filter(Boolean).length : 0;
  } catch {}
  return { cpu, memory, workloads };
}

function allowedImageRegistries() {
  return (process.env.IZ_ALLOWED_IMAGE_REGISTRIES || "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
}

function validateImageReference(image) {
  if (typeof image !== "string" || image.length > 320) throw new Error("invalid_container_image_reference");
  const match = image.match(/^([a-z0-9.-]+(?::[0-9]{1,5})?)[/]([a-z0-9]+(?:[._-][a-z0-9]+)*(?:[/][a-z0-9]+(?:[._-][a-z0-9]+)*)*)@sha256:([a-f0-9]{64})$/);
  if (!match) throw new Error("image_must_be_fully_qualified_and_digest_pinned");
  const registry = match[1].toLowerCase();
  if (!allowedImageRegistries().includes(registry)) throw new Error("image_registry_not_allowed");
  return image;
}

function buildDockerArgs(workload) {
  if (!workload || typeof workload !== "object") throw new Error("invalid_workload");
  if (typeof workload.id !== "string" || !/^[a-zA-Z0-9_-]{12,64}$/.test(workload.id)) throw new Error("invalid_workload_id");
  validateImageReference(workload.image);
  if (workload.port !== undefined && workload.port !== null &&
      (!Number.isInteger(workload.port) || workload.port < 1 || workload.port > 65535)) {
    throw new Error("invalid_workload_port");
  }

  const containerName = "iz-" + workload.id.slice(0, 12);
  const args = [
    "run", "-d",
    "--restart", "unless-stopped",
    "--name", containerName,
    "--memory", "512m",
    "--cpus", "1",
    "--pids-limit", "256",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges:true",
    "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m"
  ];
  // Read-only root filesystems are opt-in until application image compatibility
  // has been tested; resource and privilege restrictions remain mandatory.
  if (process.env.IZ_CONTAINER_READ_ONLY === "true") args.push("--read-only");
  if (workload.port !== undefined && workload.port !== null) args.push("-p", `${workload.port}:${workload.port}`);
  args.push(workload.image);
  return { args, containerName };
}

async function execute(workload) {
  const { args, containerName } = buildDockerArgs(workload);
  await docker(["pull", workload.image]);
  const containerId = await docker(args);
  return { containerId, containerName };
}

async function tick() {
  try {
    const m = await metrics();
    await request("POST", "/api/engine/nodes/heartbeat", { name: NODE_NAME, region: REGION, ...m });
    const next = await request("GET", `/api/engine/workloads/next?node=${encodeURIComponent(NODE_NAME)}`);
    if (next.workload) {
      try {
        const result = await execute(next.workload);
        await request("POST", `/api/engine/workloads/${next.workload.id}/status`, { status:"running", ...result });
      } catch (e) {
        await request("POST", `/api/engine/workloads/${next.workload.id}/status`, { status:"failed", error:e.message });
      }
    }
  } catch (e) {
    console.error(new Date().toISOString(), e.message);
  }
}

async function startAgent() {
  NODE_CREDENTIAL = loadCredential();
  if (!NODE_CREDENTIAL) {
    if (ENROLL_TOKEN.length < 32) {
      console.error("A 32+ character IZ_NODE_ENROLL_TOKEN is required for first enrollment");
      process.exit(1);
    }
    const enrollment = await request("POST", "/api/engine/nodes/register", { name:NODE_NAME, region:REGION }, ENROLL_TOKEN);
    saveCredential(enrollment.credential);
    NODE_CREDENTIAL = enrollment.credential;
    console.log(`IZAKHONO Engine agent enrolled as ${NODE_NAME}; node credential saved with owner-only permissions`);
  } else {
    console.log(`IZAKHONO Engine agent resumed as ${NODE_NAME} -> ${CONTROL}`);
  }
  await tick();
  setInterval(tick, INTERVAL);
}

module.exports = { loadCredential, saveCredential, request, buildDockerArgs, validateImageReference, allowedImageRegistries };

if (require.main === module) {
  startAgent().catch(error => {
    console.error("IZAKHONO Engine agent startup failed:", error.message);
    process.exitCode = 1;
  });
}
