import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { Pool } from "pg";
import { validateHostname, validateOrigin, validateOriginDns, validateGatewayInput, validatePolicy, evaluateRequest } from "./policy.mjs";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DB_POOL_MAX || 10), ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
const now = () => new Date().toISOString();
const id = () => randomUUID();
const json = (res, status, data, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(data));
};
const readBody = req => new Promise((resolve, reject) => {
  let raw = "";
  req.on("data", chunk => { raw += chunk; if (raw.length > 1_000_000) reject(new Error("Request body too large")); });
  req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error("Invalid JSON")); } });
  req.on("error", reject);
});
const authorized = (req, key) => Boolean(key && req.headers.authorization === `Bearer ${key}`);

function validateDnsRecord(input) {
  if (!input || typeof input !== "object") return "Record must be an object";
  const name = String(input.name || "").trim();
  if (!(name === "@" || /^(?:\*|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(name))) return "Use @ or a relative DNS label under the configured zone";
  if (!["A", "AAAA", "CNAME", "TXT"].includes(input.record_type)) return "Supported record types are A, AAAA, CNAME and TXT";
  const value = String(input.value || "");
  if (!value || value.length > 1000 || /[\r\n]/.test(value)) return "Invalid DNS record value";
  if (input.record_type === "A" && isIP(value) !== 4) return "A record requires a valid IPv4 address";
  if (input.record_type === "AAAA" && isIP(value) !== 6) return "AAAA record requires a valid IPv6 address";
  if (input.record_type === "CNAME" && !validateHostname(value.replace(/\.$/, ""))) return "CNAME target must be a public hostname";
  if (input.record_type === "TXT" && /["\\\x00-\x1f]/.test(value)) return "TXT value must be printable text without quotes, backslashes or line breaks";
  if (!Number.isInteger(input.ttl ?? 300) || (input.ttl ?? 300) < 30 || (input.ttl ?? 300) > 86400) return "TTL must be 30..86400 seconds";
  return null;
}

async function callDnsController(path, method, payload) {
  if (!process.env.IZAKHONO_DNS_API_URL || !process.env.IZAKHONO_DNS_API_KEY || !process.env.EDGE_DNS_ZONE) {
    const error = new Error("Owned DNS controller adapter is not configured");
    error.statusCode = 503;
    throw error;
  }
  const response = await fetch(process.env.IZAKHONO_DNS_API_URL.replace(/\/$/, "") + path, {
    method,
    headers: { "content-type": "application/json", "x-api-key": process.env.IZAKHONO_DNS_API_KEY },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(5000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.detail || data.error || "Owned DNS controller request failed");
    error.statusCode = 502;
    throw error;
  }
  return data;
}

function dnsFqdn(name) {
  const zone = String(process.env.EDGE_DNS_ZONE || "").replace(/\.$/, "").toLowerCase();
  const clean = String(name || "").trim().toLowerCase();
  if (!validateHostname(zone)) throw new Error("EDGE_DNS_ZONE is invalid");
  if (clean === "@") return zone;
  if (!/^(?:\*|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(clean)) throw new Error("Invalid relative DNS name");
  return clean + "." + zone;
}

async function audit(actor, action, type, entityId, details = {}) {
  await pool.query("INSERT INTO edge_audit_events (id,actor,action,entity_type,entity_id,details_json,occurred_at) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)",
    [id(), actor, action, type, entityId, JSON.stringify(details), now()]);
}

async function evaluate(host, uri, method, ip) {
  const result = await pool.query(
    "SELECT id,policy_type,config_json,enabled FROM edge_policies WHERE enabled=true AND (domain_id IS NULL OR domain_id=(SELECT id FROM edge_domains WHERE hostname=$1))",
    [host]
  );
  const policies = [];
  for (const row of result.rows) {
    const config = row.config_json;
    const policy = { type: row.policy_type, config, enabled: row.enabled };
    if (row.policy_type === "RATE_LIMIT") {
      const seconds = config.windowSeconds;
      const bucketStart = Math.floor(Date.now() / (seconds * 1000)) * seconds;
      const bucketKey = `${host}:${ip}:${bucketStart}`;
      const counter = await pool.query(
        "INSERT INTO edge_rate_counters (policy_id,bucket_key,request_count,updated_at) VALUES ($1,$2,1,$3) ON CONFLICT (policy_id,bucket_key) DO UPDATE SET request_count=edge_rate_counters.request_count+1,updated_at=EXCLUDED.updated_at RETURNING request_count",
        [row.id, bucketKey, now()]
      );
      policy.currentCount = Number(counter.rows[0].request_count);
    }
    policies.push(policy);
  }
  return evaluateRequest({ url: new URL(uri, `https://${host}`).toString(), method, headers: new Headers({ "x-real-ip": ip }) }, policies);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname === "/" && req.method === "GET") {
      const page = await readFile(new URL("../public/index.html", import.meta.url));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return res.end(page);
    }
    if (url.pathname === "/health" && req.method === "GET") {
      await pool.query("SELECT 1");
      return json(res, 200, { ok: true, service: "IZAKHONO EDGE", database: "reachable" });
    }
    if (url.pathname === "/api/capabilities" && req.method === "GET") {
      return json(res, 200, {
        controlPlane: "implemented",
        policyEvaluation: "implemented",
        ownedAuthoritativeDns: process.env.IZAKHONO_DNS_API_URL ? "adapter-configured-not-verified" : "not-connected",
        ownedTlsEdge: "existing-component-not-connected",
        globalAnycast: "not-provisioned",
        volumetricDdosScrubbing: "not-provisioned",
        globalCdn: "not-provisioned",
        publicProtection: "not-verified"
      });
    }
    if (url.pathname === "/internal/authorize" && req.method === "GET") {
      if (!process.env.EDGE_GATEWAY_TOKEN || req.headers["x-edge-gateway-token"] !== process.env.EDGE_GATEWAY_TOKEN) return json(res, 401, { error: "Unauthorized gateway" });
      const input = validateGatewayInput({
        host: String(req.headers["x-forwarded-host"] || "").toLowerCase(),
        uri: req.headers["x-forwarded-uri"] || "/",
        method: req.headers["x-forwarded-method"] || "GET",
        ip: String(req.headers["x-real-ip"] || "")
      });
      if (!input.ok) return json(res, 400, { error: input.error });
      const { host, uri, method, ip } = input;
      const decision = await evaluate(host, uri, method, ip);
      if (decision.action === "BLOCK") {
        await audit("edge-gateway", "REQUEST_BLOCKED", "request", id(), { host, ip, reasons: decision.reasons });
        return json(res, 403, { error: "Blocked by IZAKHONO EDGE", reasons: decision.reasons }, { "x-edge-decision": "BLOCK", "x-edge-reason": decision.reasons.join(",") });
      }
      res.writeHead(204, { "x-edge-decision": "ALLOW" });
      return res.end();
    }
    if (!authorized(req, process.env.EDGE_ADMIN_TOKEN)) return json(res, 401, { error: "Unauthorized" });

    if (url.pathname === "/api/dns/status" && req.method === "GET") {
      if (!process.env.IZAKHONO_DNS_API_URL || !process.env.IZAKHONO_DNS_API_KEY || !process.env.EDGE_DNS_ZONE) return json(res, 200, { configured: false, status: "not-connected" });
      const health = await callDnsController("/health", "GET");
      return json(res, 200, { configured: true, status: "controller-reachable", zone: health.zone, expectedZone: process.env.EDGE_DNS_ZONE });
    }
    if (url.pathname === "/api/dns/records" && (req.method === "POST" || req.method === "DELETE")) {
      const input = await readBody(req);
      const invalid = validateDnsRecord(input);
      if (invalid) return json(res, 400, { error: invalid });
      const record = { name: input.name, record_type: input.record_type, value: input.record_type === "TXT" ? '"' + input.value + '"' : input.value, ttl: input.ttl ?? 300 };
      const result = await callDnsController("/v1/records", req.method, record);
      await audit("owner", req.method === "POST" ? "DNS_RECORD_UPSERTED" : "DNS_RECORD_DELETED", "dns_record", result.name || input.name, { type: input.record_type, value: input.record_type === "TXT" ? "[redacted]" : input.value });
      return json(res, 200, result);
    }
    if (url.pathname === "/api/dns/resolve" && req.method === "GET") {
      const fqdn = dnsFqdn(url.searchParams.get("name"));
      const result = await callDnsController("/v1/resolve/" + encodeURIComponent(fqdn), "GET");
      return json(res, 200, result);
    }
    if (url.pathname === "/api/domains" && req.method === "GET") {
      const result = await pool.query("SELECT * FROM edge_domains ORDER BY created_at DESC LIMIT 500");
      return json(res, 200, result.rows);
    }
    if (url.pathname === "/api/domains" && req.method === "POST") {
      const input = await readBody(req);
      const hostname = String(input.hostname || "").trim().toLowerCase();
      if (!validateHostname(hostname)) return json(res, 400, { error: "A valid public hostname is required" });
      const recordId = id();
      await pool.query("INSERT INTO edge_domains (id,hostname,tenant_id,status,created_at,updated_at) VALUES ($1,$2,$3,'PENDING',$4,$4)", [recordId, hostname, input.tenantId || null, now()]);
      await audit("owner", "DOMAIN_REGISTERED", "domain", recordId, { hostname });
      return json(res, 201, { id: recordId, hostname, status: "PENDING", note: "Registration does not change registrar delegation or DNS records." });
    }
    if (url.pathname === "/api/routes" && req.method === "GET") {
      const result = await pool.query("SELECT r.*,d.hostname FROM edge_routes r JOIN edge_domains d ON d.id=r.domain_id ORDER BY r.created_at DESC LIMIT 500");
      return json(res, 200, result.rows);
    }
    if (url.pathname === "/api/routes" && req.method === "POST") {
      const input = await readBody(req);
      if (!input.domainId || !await validateOriginDns(input.originUrl)) return json(res, 400, { error: "Valid HTTP(S) origin resolving only to public IP addresses is required" });
      const domain = await pool.query("SELECT id FROM edge_domains WHERE id=$1", [input.domainId]);
      if (!domain.rowCount) return json(res, 404, { error: "Domain not found" });
      const recordId = id();
      await pool.query("INSERT INTO edge_routes (id,domain_id,origin_url,origin_host_header,enabled,created_at,updated_at) VALUES ($1,$2,$3,$4,false,$5,$5)", [recordId, input.domainId, input.originUrl, input.originHostHeader || null, now()]);
      await audit("owner", "ORIGIN_ROUTE_STAGED", "route", recordId, { domainId: input.domainId, originUrl: input.originUrl });
      return json(res, 201, { id: recordId, status: "STAGED_DISABLED", note: "Route remains disabled until origin ownership and health are verified." });
    }
    if (url.pathname === "/api/policies" && req.method === "GET") {
      const result = await pool.query("SELECT * FROM edge_policies ORDER BY created_at DESC LIMIT 500");
      return json(res, 200, result.rows);
    }
    if (url.pathname === "/api/policies" && req.method === "POST") {
      const input = await readBody(req);
      const check = validatePolicy(input);
      if (!check.ok) return json(res, 400, { error: check.error });
      if (input.domainId) {
        const domain = await pool.query("SELECT id FROM edge_domains WHERE id=$1", [input.domainId]);
        if (!domain.rowCount) return json(res, 404, { error: "Domain not found" });
      }
      const recordId = id();
      await pool.query("INSERT INTO edge_policies (id,domain_id,policy_type,config_json,enabled,created_at,updated_at) VALUES ($1,$2,$3,$4::jsonb,true,$5,$5)", [recordId, input.domainId || null, input.type, JSON.stringify(input.config), now()]);
      await audit("owner", "POLICY_CREATED", "policy", recordId, { type: input.type });
      return json(res, 201, { id: recordId, type: input.type, enabled: true });
    }
    if (url.pathname === "/api/evaluate" && req.method === "POST") {
      const input = await readBody(req);
      let target;
      try { target = new URL(input.url); } catch { return json(res, 400, { error: "Valid URL is required" }); }
      const decision = await evaluate(target.hostname.toLowerCase(), target.pathname + target.search, input.method || "GET", String(input.ip || ""));
      return json(res, decision.action === "BLOCK" ? 403 : 200, decision);
    }
    if (url.pathname === "/api/audit" && req.method === "GET") {
      const result = await pool.query("SELECT * FROM edge_audit_events ORDER BY occurred_at DESC LIMIT 200");
      return json(res, 200, result.rows);
    }
    return json(res, 404, { error: "Not found" });
  } catch (error) {
    if (url.pathname === "/internal/authorize") {
      // Authorization must fail closed when the policy database or audit store is unavailable.
      return json(res, 503, { error: "EDGE authorization unavailable" }, { "retry-after": "5" });
    }
    return json(res, error.statusCode || (error.message === "Invalid JSON" || error.message === "Request body too large" ? 400 : 500), { error: error.message || "Internal server error" });
  }
});

const port = Number(process.env.PORT || 8787);
server.listen(port, "0.0.0.0", () => process.stdout.write(`IZAKHONO EDGE listening on ${port}\n`));
process.on("SIGTERM", async () => { server.close(); await pool.end(); process.exit(0); });
