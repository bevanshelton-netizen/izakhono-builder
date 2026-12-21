import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyOperatorToken, authorizeRole, auditOperatorEvent } from "./auth.mjs";
import { createRuntimeAdapter } from "./runtime-adapter.mjs";

const PORT = Number.parseInt(process.env.PORT ?? "8080", 10);
const HOST = process.env.HOST ?? "0.0.0.0";
const RELEASE = process.env.IZ_HOST_RELEASE ?? "0.1.0";
const NODE_ID = process.env.IZ_HOST_NODE_ID ?? "CONTROL-PLANE-LOCAL";

export function overview() {
  const runtimeAdapter = createRuntimeAdapter();
  return {
    product: "IZAKHONO HOST",
    release: RELEASE,
    controlPlaneNode: NODE_ID,
    controlPlaneStatus: "ready",
    softwareNodes: ["NODE01", "NODE02", "NODE03", "NODE04"].map(id => ({
      id,
      classification: "software-component",
      executionHost: false
    })),
    runtime: {
      adapter: runtimeAdapter.status(),
      connected: false,
      state: "not-connected",
      approvedNodes: 0,
      executionHosts: [],
      note: "No approved physical execution host is connected. NODE01–NODE04 are software components and are not execution hosts."
    },
    launch: {
      allowed: false,
      blockers: ["approved-runtime-host-not-connected", "authentication-and-tenant-isolation-not-implemented"]
    },
    capabilities: {
      dashboard: true,
      readOnlyOverview: true,
      provisioning: false,
      customerAuthentication: false,
      billing: false,
      productionRouting: false
    }
  };
}

function applySecurityHeaders(res) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("cross-origin-resource-policy", "same-origin");
}

function sendJson(res, status, payload) {
  applySecurityHeaders(res);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
  });
  res.end(JSON.stringify(payload));
}

export function parseRequestUrl(requestUrl) {
  try {
    return new URL(requestUrl ?? "/", "http://localhost");
  } catch {
    return null;
  }
}

export function createHostServer() {
  const authFailures = new Map();
  const AUTH_WINDOW_MS = 60_000;
  const AUTH_FAILURE_LIMIT = 12;
  const AUTH_BUCKET_LIMIT = 512;

  function authRateLimited(key, now = Date.now()) {
    const current = authFailures.get(key);
    if (!current || now - current.startedAt >= AUTH_WINDOW_MS) {
      authFailures.delete(key);
      return false;
    }
    return current.count >= AUTH_FAILURE_LIMIT;
  }

  function recordAuthFailure(key, now = Date.now()) {
    let current = authFailures.get(key);
    if (!current || now - current.startedAt >= AUTH_WINDOW_MS) current = { startedAt: now, count: 0 };
    current.count += 1;
    authFailures.delete(key);
    authFailures.set(key, current);
    while (authFailures.size > AUTH_BUCKET_LIMIT) authFailures.delete(authFailures.keys().next().value);
  }

  return createServer((req, res) => {
    const url = parseRequestUrl(req.url);
    if (!url) return sendJson(res, 400, { error: "bad-request" });
    if (req.method !== "GET") {
      res.setHeader("allow", "GET");
      return sendJson(res, 405, { error: "method-not-allowed" });
    }

    if (url.pathname === "/health" || url.pathname === "/healthz") {
      return sendJson(res, 200, {
        status: "control-plane-ready",
        runtimeConnected: false,
        release: RELEASE
      });
    }

    if (url.pathname === "/api/v1/overview") {
      return sendJson(res, 200, overview());
    }

    if (url.pathname === "/api/v1/operator/diagnostics") {
      const rateKey = req.socket.remoteAddress ?? "unknown";
      if (authRateLimited(rateKey)) {
        res.setHeader("retry-after", "60");
        return sendJson(res, 429, { error: "too-many-auth-attempts" });
      }
      const authorization = req.headers.authorization ?? "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : undefined;
      const verified = verifyOperatorToken(token, process.env.HOST_OPERATOR_JWT_SECRET);
      if (!verified.ok) {
        recordAuthFailure(rateKey);
        auditOperatorEvent({ event: "operator-diagnostics", route: url.pathname, outcome: verified.reason });
        const status = verified.reason === "auth-not-configured" ? 503 : 401;
        return sendJson(res, status, { error: status === 503 ? "operator-auth-not-configured" : "unauthorized" });
      }
      authFailures.delete(rateKey);
      const principal = verified.principal;
      if (!authorizeRole(principal, ["viewer", "operator", "admin"])) {
        auditOperatorEvent({ event: "operator-diagnostics", ...principal, route: url.pathname, outcome: "forbidden" });
        return sendJson(res, 403, { error: "forbidden" });
      }
      auditOperatorEvent({ event: "operator-diagnostics", ...principal, route: url.pathname, outcome: "allowed" });
      return sendJson(res, 200, {
        operator: { subject: principal.subject, role: principal.role },
        runtimeConnected: false,
        approvedNodes: 0,
        provisioningEnabled: false,
        launchAllowed: false
      });
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      const nonce = randomBytes(18).toString("base64");
      applySecurityHeaders(res);
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      });
      return res.end(DASHBOARD.replaceAll("__CSP_NONCE__", nonce));
    }

    return sendJson(res, 404, { error: "not-found" });
  });
}

const DASHBOARD = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>IZAKHONO HOST — Control Plane</title>
<style nonce="__CSP_NONCE__">
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#10141c;color:#eef2f7}
body{max-width:960px;margin:0 auto;padding:2rem 1.25rem}
header{display:flex;justify-content:space-between;align-items:center;gap:1rem;border-bottom:1px solid #303947;padding-bottom:1rem}
h1{font-size:1.5rem;margin:.2rem 0} .eyebrow{color:#9fb1c8;letter-spacing:.12em;font-size:.75rem}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:1rem;margin:1.5rem 0}
.card{background:#1a2230;border:1px solid #303947;border-radius:12px;padding:1.1rem}
.status{font-size:1.1rem;font-weight:700} .muted{color:#a8b6c8}
.warning{border-left:4px solid #d6a44b;padding:.8rem 1rem;background:#29251c;border-radius:4px}
code{overflow-wrap:anywhere}
</style>
</head>
<body>
<header><div><div class="eyebrow">IZAKHONO NETWORK</div><h1>HOST Control Plane</h1></div><span class="muted">Foundation · Read-only</span></header>
<p class="muted">A locally runnable foundation for our own hosting platform. No vendor runtime dependency.</p>
<div id="status" class="warning" role="status">Loading verified control-plane status…</div>
<div id="cards" class="grid"></div>
<p class="muted">This console is an engineering foundation, not a public customer portal. Authentication, tenant isolation and an approved runtime are required before external exposure or provisioning.</p>
<script nonce="__CSP_NONCE__">
(async()=>{
 const status=document.querySelector("#status"),cards=document.querySelector("#cards");
 try{
  const r=await fetch("/api/v1/overview",{cache:"no-store"});
  if(!r.ok) throw new Error("Overview request failed");
  const d=await r.json();
  status.textContent="Runtime not connected — provisioning and public launch remain blocked.";
  const rows=[
   ["Control plane",d.controlPlaneStatus],
   ["Release",d.release],
   ["Control-plane identity",d.controlPlaneNode],
   ["Software nodes",d.softwareNodes.map(node=>node.id).join(", ")],
   ["Physical execution hosts",String(d.runtime.executionHosts.length)],
   ["Provisioning",d.capabilities.provisioning?"enabled":"disabled"],
   ["Launch gate",d.launch.allowed?"open":"blocked"]
  ];
  for(const [label,value] of rows){
   const card=document.createElement("section");card.className="card";
   const h=document.createElement("div");h.className="muted";h.textContent=label;
   const v=document.createElement("div");v.className="status";v.textContent=value;
   card.append(h,v);cards.append(card);
  }
 }catch(e){status.textContent="Status unavailable. Treat runtime as blocked.";status.setAttribute("aria-live","assertive");}
})();
</script>
</body>
</html>`;
 
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  createHostServer().listen(PORT, HOST, () => {
    process.stdout.write(`IZAKHONO HOST control plane listening on ${HOST}:${PORT}\n`);
  });
}
