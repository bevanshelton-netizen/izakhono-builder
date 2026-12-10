import { validateHostname, validateOrigin, validatePolicy, evaluateRequest } from "./policy.mjs";

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

function authorized(request, env) {
  const expected = env.EDGE_ADMIN_TOKEN;
  return Boolean(expected && request.headers.get("authorization") === `Bearer ${expected}`);
}

async function audit(db, actor, action, type, entityId, details = {}) {
  await db.prepare("INSERT INTO edge_audit_events (id,actor,action,entity_type,entity_id,details_json,occurred_at) VALUES (?,?,?,?,?,?,?)")
    .bind(id(), actor, action, type, entityId, JSON.stringify(details), now()).run();
}

async function body(request) {
  try { return await request.json(); } catch { return null; }
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/health") return json({ ok: true, service: "IZAKHONO EDGE", status: "control-plane-ready" });
  if (url.pathname === "/internal/authorize" && request.method === "GET") {
    if (!env.EDGE_GATEWAY_TOKEN || request.headers.get("x-edge-gateway-token") !== env.EDGE_GATEWAY_TOKEN) return json({ error: "Unauthorized gateway" }, 401);
    if (!env.DB) return json({ error: "Database binding DB is not configured" }, 503);
    const host = String(request.headers.get("x-forwarded-host") || "").split(":")[0].toLowerCase();
    const uri = request.headers.get("x-forwarded-uri") || "/";
    const method = request.headers.get("x-forwarded-method") || "GET";
    const ip = request.headers.get("x-real-ip") || "";
    if (!validateHostname(host)) return json({ error: "Invalid forwarded hostname" }, 400);
    let target;
    try { target = new URL(uri, `https://${host}`).toString(); } catch { return json({ error: "Invalid forwarded URI" }, 400); }
    const rows = await env.DB.prepare("SELECT id,policy_type,config_json,enabled FROM edge_policies WHERE enabled=1 AND (domain_id IS NULL OR domain_id=(SELECT id FROM edge_domains WHERE hostname=?))")
      .bind(host).all();
    const policies = [];
    for (const row of rows.results || []) {
      const config = JSON.parse(row.config_json);
      const policy = { type: row.policy_type, config, enabled: Boolean(row.enabled) };
      if (row.policy_type === "RATE_LIMIT") {
        const bucketStart = Math.floor(Date.now() / (config.windowSeconds * 1000)) * config.windowSeconds;
        const bucketKey = `${host}:${ip}:${bucketStart}`;
        const counter = await env.DB.prepare("INSERT INTO edge_rate_counters (policy_id,bucket_key,request_count,updated_at) VALUES (?,?,1,?) ON CONFLICT(policy_id,bucket_key) DO UPDATE SET request_count=edge_rate_counters.request_count+1,updated_at=excluded.updated_at RETURNING request_count")
          .bind(row.id, bucketKey, now()).first();
        const bucket = Math.floor(Date.now() / (config.windowSeconds * 1000));
        policy.counters = { [`${host}:${ip}:${bucket}`]: Number(counter?.request_count || 1) - 1 };
      }
      policies.push(policy);
    }
    const result = evaluateRequest({ url: target, method, headers: new Headers({ "x-real-ip": ip }) }, policies);
    if (result.action === "BLOCK") {
      await audit(env.DB, "edge-gateway", "REQUEST_BLOCKED", "request", id(), { host, ip, reasons: result.reasons });
      return new Response("Request blocked by IZAKHONO EDGE", { status: 403, headers: { "content-type": "text/plain", "x-edge-decision": "BLOCK", "x-edge-reason": result.reasons.join(",") } });
    }
    return new Response(null, { status: 204, headers: { "x-edge-decision": "ALLOW" } });
  }
  if (url.pathname === "/api/capabilities" && request.method === "GET") {
    return json({
      controlPlane: "implemented",
      policyEvaluation: "implemented",
      ownedAuthoritativeDns: "existing-component-not-connected",
      ownedTlsEdge: "existing-component-not-connected",
      globalAnycast: "not-provisioned",
      volumetricDdosScrubbing: "not-provisioned",
      globalCdn: "not-provisioned",
      publicProtection: "not-verified"
    });
  }
  if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);
  if (!env.DB) return json({ error: "Database binding DB is not configured" }, 503);

  if (url.pathname === "/api/domains" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT * FROM edge_domains ORDER BY created_at DESC LIMIT 500").all();
    return json(result.results || []);
  }
  if (url.pathname === "/api/domains" && request.method === "POST") {
    const input = await body(request);
    const hostname = String(input?.hostname || "").trim().toLowerCase();
    if (!validateHostname(hostname)) return json({ error: "A valid public hostname is required" }, 400);
    const recordId = id();
    await env.DB.prepare("INSERT INTO edge_domains (id,hostname,tenant_id,status,created_at,updated_at) VALUES (?,?,?,'PENDING',?,?)")
      .bind(recordId, hostname, input?.tenantId || null, now(), now()).run();
    await audit(env.DB, "owner", "DOMAIN_REGISTERED", "domain", recordId, { hostname });
    return json({ id: recordId, hostname, status: "PENDING", note: "Registration does not change registrar delegation or DNS records." }, 201);
  }
  if (url.pathname === "/api/routes" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT r.*,d.hostname FROM edge_routes r JOIN edge_domains d ON d.id=r.domain_id ORDER BY r.created_at DESC LIMIT 500").all();
    return json(result.results || []);
  }
  if (url.pathname === "/api/routes" && request.method === "POST") {
    const input = await body(request);
    if (!input?.domainId || !validateOrigin(input?.originUrl)) return json({ error: "Valid domainId and public HTTP(S) originUrl are required" }, 400);
    const domain = await env.DB.prepare("SELECT id FROM edge_domains WHERE id=?").bind(input.domainId).first();
    if (!domain) return json({ error: "Domain not found" }, 404);
    const recordId = id();
    await env.DB.prepare("INSERT INTO edge_routes (id,domain_id,origin_url,origin_host_header,enabled,created_at,updated_at) VALUES (?,?,?,?,0,?,?)")
      .bind(recordId, input.domainId, input.originUrl, input.originHostHeader || null, now(), now()).run();
    await audit(env.DB, "owner", "ORIGIN_ROUTE_STAGED", "route", recordId, { domainId: input.domainId, originUrl: input.originUrl });
    return json({ id: recordId, status: "STAGED_DISABLED", note: "Route remains disabled until origin ownership and health are verified." }, 201);
  }
  if (url.pathname === "/api/policies" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT * FROM edge_policies ORDER BY created_at DESC LIMIT 500").all();
    return json((result.results || []).map(row => ({ ...row, config: JSON.parse(row.config_json) })));
  }
  if (url.pathname === "/api/policies" && request.method === "POST") {
    const input = await body(request);
    const check = validatePolicy(input);
    if (!check.ok) return json({ error: check.error }, 400);
    if (input.domainId) {
      const domain = await env.DB.prepare("SELECT id FROM edge_domains WHERE id=?").bind(input.domainId).first();
      if (!domain) return json({ error: "Domain not found" }, 404);
    }
    const recordId = id();
    await env.DB.prepare("INSERT INTO edge_policies (id,domain_id,policy_type,config_json,enabled,created_at,updated_at) VALUES (?,?,?,?,1,?,?)")
      .bind(recordId, input.domainId || null, input.type, JSON.stringify(input.config), now(), now()).run();
    await audit(env.DB, "owner", "POLICY_CREATED", "policy", recordId, { type: input.type });
    return json({ id: recordId, type: input.type, enabled: true }, 201);
  }
  if (url.pathname === "/api/evaluate" && request.method === "POST") {
    const input = await body(request);
    if (!input?.url) return json({ error: "url is required" }, 400);
    let hostname;
    try { hostname = new URL(input.url).hostname.toLowerCase(); } catch { return json({ error: "Invalid URL" }, 400); }
    const ip = String(input?.headers?.["x-real-ip"] || input?.headers?.["cf-connecting-ip"] || "");
    const rows = await env.DB.prepare("SELECT id,policy_type,config_json,enabled FROM edge_policies WHERE enabled=1 AND (domain_id IS NULL OR domain_id=(SELECT id FROM edge_domains WHERE hostname=?))")
      .bind(hostname).all();
    const policies = [];
    for (const row of rows.results || []) {
      const config = JSON.parse(row.config_json);
      const policy = { type: row.policy_type, config, enabled: Boolean(row.enabled) };
      if (row.policy_type === "RATE_LIMIT") {
        const bucketStart = Math.floor(Date.now() / (config.windowSeconds * 1000)) * config.windowSeconds;
        const bucketKey = `${hostname}:${ip}:${bucketStart}`;
        const counter = await env.DB.prepare("INSERT INTO edge_rate_counters (policy_id,bucket_key,request_count,updated_at) VALUES (?,?,1,?) ON CONFLICT(policy_id,bucket_key) DO UPDATE SET request_count=edge_rate_counters.request_count+1,updated_at=excluded.updated_at RETURNING request_count")
          .bind(row.id, bucketKey, now()).first();
        policy.counters = { [`${hostname}:${ip}:${Math.floor(Date.now() / (config.windowSeconds * 1000))}`]: Number(counter?.request_count || 1) - 1 };
      }
      policies.push(policy);
    }
    const result = evaluateRequest({ url: input.url, method: input.method || "GET", headers: new Headers(input.headers || {}) }, policies);
    await audit(env.DB, "edge-gateway", "REQUEST_EVALUATED", "request", id(), { hostname, action: result.action, reasons: result.reasons });
    return json(result, result.action === "BLOCK" ? 403 : 200);
  }
  if (url.pathname === "/api/audit" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT * FROM edge_audit_events ORDER BY occurred_at DESC LIMIT 200").all();
    return json(result.results || []);
  }
  return json({ error: "Not found" }, 404);
}

export default { fetch: handleRequest };
