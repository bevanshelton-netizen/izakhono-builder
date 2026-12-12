import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
function ipv4Number(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts.reduce((value, part) => value * 256 + part, 0);
}

function isPublicIPv4(address) {
  const value = ipv4Number(address);
  if (value === null) return false;
  const inRange = (base, bits) => Math.floor(value / (2 ** (32 - bits))) === Math.floor(base / (2 ** (32 - bits)));
  const blocked = [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]];
  return !blocked.some(([base,bits]) => inRange(ipv4Number(base), bits));
}

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return isPublicIPv4(address);
  if (family !== 6) return false;
  const value = address.toLowerCase().split('%')[0];
  if (value.startsWith('::ffff:')) {
    const tail = value.slice(7);
    if (isIP(tail) === 4) return isPublicIPv4(tail);
    return false;
  }
  return /^[23][0-9a-f]{3}:/.test(value) && !value.startsWith('2001:db8:');
}

function isPrivateLiteral(host) {
  const value = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (value.endsWith('.local') || value.endsWith('.internal')) return true;
  const family = isIP(value);
  return family !== 0 && !isPublicAddress(value);
}

export function validateHostname(value) {
  if (typeof value !== "string") return false;
  const host = value.trim().toLowerCase();
  return HOST_RE.test(host) && !isPrivateLiteral(host);
}

export function validateOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (url.username || url.password) return false;
    return !isPrivateLiteral(url.hostname);
  } catch {
    return false;
  }
}

export async function validateOriginDns(value) {
  if (!validateOrigin(value)) return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every(entry => isPublicAddress(entry.address));
  } catch {
    return false;
  }
}

export function validateGatewayInput({ host, uri, method, ip }) {
  if (typeof host !== "string" || !validateHostname(host)) return { ok: false, error: "INVALID_HOSTNAME" };
  if (typeof uri !== "string" || !uri.startsWith("/") || uri.startsWith("//") || uri.includes("\\r") || uri.includes("\\n")) return { ok: false, error: "INVALID_URI" };
  try {
    const parsed = new URL(uri, "https://" + host);
    if (parsed.origin !== "https://" + host || parsed.username || parsed.password) return { ok: false, error: "INVALID_URI" };
  } catch { return { ok: false, error: "INVALID_URI" }; }
  if (typeof method !== "string" || !/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/i.test(method)) return { ok: false, error: "INVALID_METHOD" };
  if (typeof ip !== "string" || isIP(ip) === 0) return { ok: false, error: "INVALID_CLIENT_IP" };
  return { ok: true, host: host.toLowerCase(), uri, method: method.toUpperCase(), ip };
}

export function validatePolicy(policy) {
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) return { ok: false, error: "Policy must be an object" };
  const { type, config } = policy;
  const allowed = new Set(["RATE_LIMIT", "IP_ALLOW_DENY", "METHODS", "PATH_RULES"]);
  if (!allowed.has(type)) return { ok: false, error: "Unsupported policy type" };
  if (!config || typeof config !== "object" || Array.isArray(config)) return { ok: false, error: "Policy config must be an object" };
  if (type === "RATE_LIMIT") {
    if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 10000) return { ok: false, error: "limit must be 1..10000" };
    if (!Number.isInteger(config.windowSeconds) || config.windowSeconds < 1 || config.windowSeconds > 3600) return { ok: false, error: "windowSeconds must be 1..3600" };
  }
  if (type === "METHODS") {
    if (!Array.isArray(config.allow) || config.allow.length === 0 || config.allow.some(x => !["GET","HEAD","POST","PUT","PATCH","DELETE","OPTIONS"].includes(x))) return { ok: false, error: "Invalid allowed methods" };
  }
  if (type === "IP_ALLOW_DENY") {
    if (!Array.isArray(config.allow ?? []) || !Array.isArray(config.deny ?? [])) return { ok: false, error: "allow and deny must be arrays" };
  }
  if (type === "PATH_RULES") {
    if (!Array.isArray(config.block ?? [])) return { ok: false, error: "block must be an array" };
    if ((config.block ?? []).some(x => typeof x !== "string" || x.length > 256)) return { ok: false, error: "Invalid path rule" };
  }
  return { ok: true };
}

const ATTACK_PATTERNS = [
  /(?:\.\.\/|%2e%2e%2f)/i,
  /<script[\s>]/i,
  /(?:union\s+select|sleep\s*\()/i,
  /(?:\bor\b|\band\b)\s+['"]?\w+['"]?\s*=\s*['"]?\w+/i,
  /(?:%00|\x00)/i
];

export function evaluateRequest(request, policies = [], now = Date.now()) {
  const url = new URL(request.url);
  const method = (request.method || "GET").toUpperCase();
  const ip = request.headers.get("x-real-ip") || "";
  const active = policies.filter(p => p && p.enabled !== false);
  const reasons = [];
  let action = "ALLOW";
  const block = reason => { action = "BLOCK"; reasons.push(reason); };

  if (!validateHostname(url.hostname)) block("INVALID_HOSTNAME");
  if (ATTACK_PATTERNS.some(pattern => pattern.test(url.pathname + url.search))) block("MALICIOUS_REQUEST_PATTERN");

  for (const policy of active) {
    const config = policy.config || {};
    if (policy.type === "METHODS" && !config.allow.includes(method)) block("METHOD_NOT_ALLOWED");
    if (policy.type === "IP_ALLOW_DENY") {
      if ((config.deny || []).includes(ip)) block("IP_DENIED");
      if ((config.allow || []).length && !(config.allow || []).includes(ip)) block("IP_NOT_ALLOWLISTED");
    }
    if (policy.type === "PATH_RULES" && (config.block || []).some(rule => url.pathname.startsWith(rule))) block("PATH_BLOCKED");
    if (policy.type === "RATE_LIMIT") {
      const bucketMs = config.windowSeconds * 1000;
      const bucket = Math.floor(now / bucketMs);
      const key = url.hostname + ":" + ip + ":" + bucket;
      const count = Number.isInteger(policy.currentCount)
        ? policy.currentCount
        : (policy.counters?.[key] || 0) + 1;
      if (policy.counters) policy.counters[key] = count;
      if (count > config.limit) block("RATE_LIMIT_EXCEEDED");
    }
  }
  return { action, reasons: [...new Set(reasons)], hostname: url.hostname.toLowerCase(), method, evaluatedAt: new Date(now).toISOString() };
}
