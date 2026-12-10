const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const PRIVATE_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);

function isPrivateLiteral(host) {
  const value = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (PRIVATE_HOSTS.has(value) || value.endsWith(".local") || value.endsWith(".internal")) return true;
  const parts = value.split(".").map(Number);
  if (parts.length === 4 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a,b] = parts;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (value.includes(":")) {
    return value === "::" || value === "::1" || value.startsWith("fc") ||
      value.startsWith("fd") || value.startsWith("fe8") || value.startsWith("fe9") ||
      value.startsWith("fea") || value.startsWith("feb") || value.startsWith("ff") ||
      value.startsWith("::ffff:127.") || value.startsWith("::ffff:10.");
  }
  return false;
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
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-real-ip") || "";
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
