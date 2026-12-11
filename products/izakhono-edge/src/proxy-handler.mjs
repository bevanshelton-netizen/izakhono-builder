import { requestPinnedOrigin } from "./origin-connector.mjs";

const HOP_BY_HOP = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailer", "transfer-encoding", "upgrade", "proxy-connection"
]);

export function filterProxyHeaders(input, { response = false } = {}) {
  const headers = {};
  const connectionTokens = String(input.connection || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const blocked = new Set([...HOP_BY_HOP, ...connectionTokens]);
  for (const [rawName, value] of Object.entries(input)) {
    const name = rawName.toLowerCase();
    if (blocked.has(name) || name.startsWith("x-edge-") || name === "x-real-ip" ||
        name === "x-forwarded-for" || name === "x-forwarded-host" ||
        name === "x-forwarded-proto" || name === "forwarded") continue;
    if (value === undefined) continue;
    headers[name] = value;
  }
  if (!response) {
    delete headers.host;
    delete headers["content-length"];
    delete headers.expect;
  }
  return headers;
}

function upstreamPath(originValue, incomingUrl) {
  const origin = new URL(originValue);
  const incoming = new URL(incomingUrl, "http://edge.invalid");
  const base = origin.pathname.endsWith("/") ? origin.pathname : origin.pathname + "/";
  const suffix = incoming.pathname.replace(/^\/+/, "");
  origin.pathname = base + suffix;
  origin.search = incoming.search;
  origin.hash = "";
  return origin.pathname + origin.search;
}

/**
 * Reverse-proxy one request through the DNS-pinned connector.
 * Redirects are relayed, never followed; every new destination needs a fresh route decision.
 */
export async function forwardProxyRequest(req, res, route, options = {}) {
  if (!route || route.enabled !== true || typeof route.origin_url !== "string") {
    res.writeHead(404, { "cache-control": "no-store" });
    return res.end("Route unavailable");
  }

  const target = new URL(route.origin_url);
  const path = upstreamPath(route.origin_url, req.url || "/");
  const headers = filterProxyHeaders(req.headers);
  headers.host = route.origin_host_header || target.host;
  headers["x-forwarded-host"] = req.headers.host || "";
  headers["x-forwarded-proto"] = options.forwardedProto === "https" ? "https" : "http";

  let upstream;
  try {
    const result = await requestPinnedOrigin(target.origin + path, {
      method: req.method,
      headers,
      hostHeader: route.origin_host_header || target.host,
      resolver: options.resolver
    });
    upstream = result.request;
  } catch {
    if (!res.headersSent) res.writeHead(502, { "cache-control": "no-store" });
    return res.end("Origin resolution or connection failed");
  }

  let finished = false;
  const fail = () => {
    if (finished) return;
    finished = true;
    if (!res.headersSent) res.writeHead(502, { "cache-control": "no-store" });
    res.end("Origin connection failed");
  };

  upstream.setTimeout(options.timeoutMs || 15000, () => upstream.destroy(new Error("ORIGIN_TIMEOUT")));
  upstream.on("response", originRes => {
    const responseHeaders = filterProxyHeaders(originRes.headers, { response: true });
    res.writeHead(originRes.statusCode || 502, responseHeaders);
    originRes.on("error", fail);
    originRes.pipe(res);
    originRes.on("end", () => { finished = true; });
  });
  upstream.on("error", fail);
  req.on("aborted", () => upstream.destroy());
  res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });
  req.pipe(upstream);
}
