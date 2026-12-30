import http from 'node:http';
import net from 'node:net';
import { Transform } from 'node:stream';
import { Readable } from 'node:stream';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { verifyEdgeConfig } from '../src/config-contract.mjs';
import { inspectRequest } from './waf-engine.mjs';
import { createValkeyCache } from './valkey-cache.mjs';

const PORT = Number(process.env.PORT || 8188);
const ADMIN_TOKEN = process.env.EDGE_ADMIN_TOKEN || '';
const TRUSTED_PROXY_SECRET = process.env.EDGE_TRUSTED_PROXY_SECRET || '';
const MAX_BODY_BYTES = Number(process.env.EDGE_MAX_BODY_BYTES || 2_097_152);
const RATE_WINDOW_MS = Number(process.env.EDGE_RATE_WINDOW_MS || 60_000);
const RATE_MAX = Number(process.env.EDGE_RATE_MAX || 240);
const UPSTREAM_TIMEOUT_MS = Number(process.env.EDGE_UPSTREAM_TIMEOUT_MS || 15_000);
const CACHE_MAX_BYTES = Number(process.env.EDGE_CACHE_MAX_BYTES || 16_777_216);
const CACHE_MAX_ITEM_BYTES = Number(process.env.EDGE_CACHE_MAX_ITEM_BYTES || 2_097_152);
const CONFIG_DIR = process.env.EDGE_CONFIG_DIR || '';
const CONFIG_PUBLIC_KEY = process.env.EDGE_CONFIG_PUBLIC_KEY_B64 ? Buffer.from(process.env.EDGE_CONFIG_PUBLIC_KEY_B64, 'base64').toString('utf8') : (process.env.EDGE_CONFIG_PUBLIC_KEY_PEM || '');
const CONFIG_RELOAD_MS = Number(process.env.EDGE_CONFIG_RELOAD_MS || 5000);
const VALKEY_URL = process.env.EDGE_VALKEY_URL || '';
const valkey = VALKEY_URL ? createValkeyCache(VALKEY_URL) : null;
let cacheBackendErrors = 0;

function parseRoutes() {
  let parsed;
  try { parsed = JSON.parse(process.env.EDGE_ROUTES_JSON || '{}'); }
  catch { throw new Error('EDGE_ROUTES_JSON must be valid JSON'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('EDGE_ROUTES_JSON must be an object');
  const routes = new Map();
  for (const [host, value] of Object.entries(parsed)) {
    const key = host.trim().toLowerCase().replace(/:\\d+$/, '').replace(/\\.$/, '');
    const config = typeof value === 'string' ? { upstream: value } : value;
    const hostname = key.startsWith('*.') ? key.slice(2) : key;
    if (!/^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)$/.test(hostname) || hostname.includes('..')) throw new Error(`invalid route host: ${host}`);
    if (!config || typeof config.upstream !== 'string') throw new Error(`route ${host} requires upstream`);
    const upstream = new URL(config.upstream);
    if (!['http:', 'https:'].includes(upstream.protocol) || upstream.username || upstream.password || upstream.search || upstream.hash) throw new Error(`unsafe upstream for ${host}`);
    const pathRoutes = Array.isArray(config.pathRoutes) ? config.pathRoutes.map(item => {
      if (!item || typeof item.prefix !== 'string' || !item.prefix.startsWith('/') || item.prefix.includes('..')) throw new Error(`invalid path route for ${host}`);
      const target = new URL(item.upstream);
      if (!['http:','https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash) throw new Error(`unsafe path upstream for ${host}`);
      return { prefix: item.prefix, upstream: target.origin, cacheSeconds: Math.max(0, Math.min(3600, Number(item.cacheSeconds || 0))) };
    }).sort((a,b) => b.prefix.length - a.prefix.length) : [];
    routes.set(key, { upstream: upstream.origin, cacheSeconds: Math.max(0, Math.min(3600, Number(config.cacheSeconds || 0))), pathRoutes });
  }
  return routes;
}
const staticRoutes = parseRoutes();
const routes = new Map(staticRoutes);
const tenantRevisions = new Map();
let signedTenantCount = 0;
let blockedRequests = 0;
const rateBuckets = new Map();
const cache = new Map();
let cacheBytes = 0;
const now = () => Date.now();
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(value));
}
function clientIp(req) {
  const remote = req.socket.remoteAddress || 'unknown';
  if (TRUSTED_PROXY_SECRET && safeEqual(req.headers['x-edge-trusted-proxy'] || '', TRUSTED_PROXY_SECRET)) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (net.isIP(forwarded)) return forwarded;
  }
  return remote.startsWith('::ffff:') ? remote.slice(7) : remote;
}
async function reloadSignedConfigs() {
  if (!CONFIG_DIR) return;
  const names = (await fs.readdir(CONFIG_DIR)).filter(name => name.endsWith('.json')).sort();
  if (names.length && !CONFIG_PUBLIC_KEY) throw new Error('EDGE_CONFIG_PUBLIC_KEY_PEM is required when signed tenant configs exist');
  const next = new Map(staticRoutes);
  const revisions = new Map();
  for (const name of names) {
    const file = path.join(CONFIG_DIR, name);
    const bundle = JSON.parse(await fs.readFile(file, 'utf8'));
    const config = bundle?.config;
    if (bundle?.schemaVersion !== 1 || !config || bundle.tenantId !== config.tenantId ||
        name !== config.tenantId + '.json' || bundle.revision !== config.revision) {
      throw new Error('invalid signed tenant configuration bundle');
    }
    const verification = verifyEdgeConfig(config, bundle.signature, CONFIG_PUBLIC_KEY);
    if (!verification.valid) throw new Error('signed tenant configuration verification failed');
    const previous = tenantRevisions.get(config.tenantId);
    const digest = bundle.signature?.digest;
    if (previous && (config.revision < previous.revision || (config.revision === previous.revision && digest !== previous.digest))) {
      throw new Error('signed tenant configuration revision rollback or same-revision mutation rejected');
    }
    revisions.set(config.tenantId, { revision: config.revision, digest });
    for (const item of config.routes) {
      const hostname = item.hostname.toLowerCase();
      if (next.has(hostname)) throw new Error('duplicate hostname in signed tenant configuration');
      const origin = new URL(item.origin);
      if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash) {
        throw new Error('signed route origin is not an approved HTTPS origin');
      }
      const cacheSeconds = item.cacheMode === 'bypass' ? 0 : item.cacheMode === 'static-only' ? 30 : 60;
      next.set(hostname, { upstream: origin.origin, originPath: origin.pathname === '/' ? '' : origin.pathname.replace(/\/$/, ''), cacheSeconds, pathRoutes: [], tenantId: config.tenantId, configRevision: config.revision });
    }
  }
  routes.clear();
  for (const [host, route] of next) routes.set(host, route);
  // Keep revision high-water marks even after a tenant route is withdrawn.
  for (const [tenantId, revision] of revisions) tenantRevisions.set(tenantId, revision);
  signedTenantCount = revisions.size;
}
function routeFor(host) {
  if (routes.has(host)) return routes.get(host);
  let best = null;
  for (const [pattern, route] of routes) {
    if (pattern.startsWith('*.') && host.endsWith(pattern.slice(1)) && (!best || pattern.length > best.length)) best = { ...route, _length: pattern.length };
  }
  return best;
}
function allowedPath(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return false; }
  if (decoded.includes('\\') || decoded.includes('\0') || /[\\x00-\\x1f\\x7f]/.test(decoded)) return false;
  return !decoded.split('/').some(segment => segment === '.' || segment === '..');
}
function rateAllowed(ip) {
  const t = now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || t - bucket.start >= RATE_WINDOW_MS) bucket = { start: t, count: 0 };
  bucket.count += 1;
  rateBuckets.set(ip, bucket);
  if (rateBuckets.size > 10_000) {
    for (const [key, value] of rateBuckets) if (t - value.start > RATE_WINDOW_MS * 2) rateBuckets.delete(key);
  }
  return bucket.count <= RATE_MAX;
}
function cacheKey(host, req) { return `${host}\n${req.url}`; }
function sharedCacheKey(key) { return 'izakhono-edge:cache:' + crypto.createHash('sha256').update(key).digest('hex'); }
function cacheGetLocal(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now()) { cache.delete(key); cacheBytes -= entry.body.length; return null; }
  cache.delete(key); cache.set(key, entry);
  return entry;
}
function cachePutLocal(key, entry) {
  if (entry.body.length > CACHE_MAX_ITEM_BYTES || entry.body.length > CACHE_MAX_BYTES) return;
  const previous = cache.get(key);
  if (previous) { cacheBytes -= previous.body.length; cache.delete(key); }
  while (cacheBytes + entry.body.length > CACHE_MAX_BYTES && cache.size) {
    const oldestKey = cache.keys().next().value;
    const oldest = cache.get(oldestKey);
    cache.delete(oldestKey); cacheBytes -= oldest.body.length;
  }
  cache.set(key, entry); cacheBytes += entry.body.length;
}
async function cacheGet(key) {
  if (valkey) {
    try {
      const raw = await valkey.get(sharedCacheKey(key));
      if (raw) {
        const value = JSON.parse(raw);
        const entry = { ...value, body: Buffer.from(value.body, 'base64') };
        if (entry.expiresAt > now()) { cachePutLocal(key, entry); return entry; }
        await valkey.del(sharedCacheKey(key));
      }
    } catch { cacheBackendErrors += 1; }
  }
  return cacheGetLocal(key);
}
async function cachePut(key, entry) {
  cachePutLocal(key, entry);
  if (!valkey || entry.body.length > CACHE_MAX_ITEM_BYTES || entry.body.length > CACHE_MAX_BYTES) return;
  try {
    const keyHash = sharedCacheKey(key);
    const ttl = Math.max(1, Math.ceil((entry.expiresAt - now()) / 1000));
    const value = JSON.stringify({ ...entry, body: entry.body.toString('base64') });
    await valkey.setex(keyHash, ttl, value);
  } catch { cacheBackendErrors += 1; }
}
async function purgeCache(tenantId = null) {
  const purged = new Set();
  for (const [key, entry] of cache) {
    if (!tenantId || entry.tenantId === tenantId) {
      cache.delete(key); cacheBytes -= entry.body.length; purged.add(sharedCacheKey(key));
    }
  }
  if (valkey) {
    try {
      let cursor = '0';
      do {
        const result = await valkey.scan(cursor,'izakhono-edge:cache:*',500);
        if (!Array.isArray(result) || result.length !== 2) throw new Error('invalid Valkey SCAN response');
        cursor = String(result[0]);
        const keys = Array.isArray(result[1]) ? result[1] : [];
        const selected = [];
        for (const keyHash of keys) {
          if (!tenantId) selected.push(keyHash);
          else {
            const raw = await valkey.get(keyHash);
            if (!raw) { selected.push(keyHash); continue; }
            try { if (JSON.parse(raw).tenantId === tenantId) selected.push(keyHash); } catch { selected.push(keyHash); }
          }
        }
        if (selected.length) {
          await valkey.del(...selected);
          for (const keyHash of selected) purged.add(keyHash);
        }
      } while (cursor !== '0');
    } catch { cacheBackendErrors += 1; }
  }
  return purged.size;
}
function responseHeaders(upstreamHeaders) {
  const headers = {};
  for (const [name, value] of upstreamHeaders) {
    const lower = name.toLowerCase();
    if (['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade'].includes(lower)) continue;
    headers[lower] = value;
  }
  headers['x-content-type-options'] = 'nosniff';
  headers['referrer-policy'] = 'strict-origin-when-cross-origin';
  headers['x-frame-options'] = 'SAMEORIGIN';
  headers['permissions-policy'] = 'camera=(), microphone=(), geolocation=()';
  headers['x-izakhono-edge'] = 'IZAKHONO-EDGE';
  return headers;
}
async function sendUpstream(req, res, host, route, ip, key, limiter) {
  const requestPath = new URL(req.url || '/', 'http://edge.invalid').pathname;
  const pathRoute = route.pathRoutes?.find(item => requestPath === item.prefix || requestPath.startsWith(item.prefix.endsWith('/') ? item.prefix : item.prefix + '/'));
  if (pathRoute) route = pathRoute;
  const upstream = new URL(route.upstream);
  const requestUrl = new URL(req.url || '/', upstream);
  if (route.originPath) requestUrl.pathname = route.originPath + requestUrl.pathname;
  const target = requestUrl;
  if (target.origin !== upstream.origin) return json(res, 400, { ok: false, error: 'invalid_target' });
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    const lower = name.toLowerCase();
    if (['host','connection','content-length','transfer-encoding','proxy-authorization','proxy-connection','upgrade','x-forwarded-for','x-real-ip','x-edge-trusted-proxy','forwarded'].includes(lower)) continue;
    if (Array.isArray(value)) headers.set(name, value.join(', '));
    else if (value !== undefined) headers.set(name, value);
  }
  headers.set('x-forwarded-host', host);
  headers.set('x-forwarded-proto', 'https');
  headers.set('x-forwarded-for', ip);
  headers.set('x-real-ip', ip);
  const method = req.method || 'GET';
  const bodyAllowed = !['GET','HEAD'].includes(method);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetch(target, {
      method, headers, body: bodyAllowed ? Readable.toWeb(req.pipe(limiter)) : undefined,
      ...(bodyAllowed ? { duplex: 'half' } : {}),
      redirect: 'manual', signal: controller.signal
    });
    const canCache = method === 'GET' && route.cacheSeconds > 0 && !req.headers.authorization && !req.headers.cookie && !response.headers.has('set-cookie') && !response.headers.has('vary') && response.status === 200;
    const type = response.headers.get('content-type') || '';
    const cacheableType = type.startsWith('text/css') || type.startsWith('text/javascript') || type.startsWith('application/javascript') || type.startsWith('application/wasm') || type.startsWith('image/png') || type.startsWith('image/jpeg') || type.startsWith('image/gif') || type.startsWith('image/webp') || type.startsWith('image/svg+xml') || type.startsWith('font/') || type.startsWith('application/font');
    const cacheable = canCache && cacheableType && !/no-store|private/i.test(response.headers.get('cache-control') || '');
    const outHeaders = responseHeaders(response.headers);
    if (cacheable) outHeaders['cache-control'] = `public, max-age=${route.cacheSeconds}`;
    res.writeHead(response.status, outHeaders);
    if (!response.body || method === 'HEAD') { res.end(); return; }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0, retain = cacheable;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (retain) {
        size += value.byteLength;
        if (size <= CACHE_MAX_ITEM_BYTES) chunks.push(Buffer.from(value));
        else { retain = false; chunks.length = 0; }
      }
      if (!res.write(Buffer.from(value))) await new Promise(resolve => res.once('drain', resolve));
    }
    res.end();
    if (retain && chunks.length) await cachePut(key, { status: response.status, headers: outHeaders, body: Buffer.concat(chunks), expiresAt: now() + route.cacheSeconds * 1000, tenantId: route.tenantId || null });
  } finally { clearTimeout(timeout); }
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://edge.invalid');
  if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, service: 'IZAKHONO EDGE', version: '1.0.0', routes: routes.size, signed_tenants: signedTenantCount, blocked_requests: blockedRequests, cache_entries: cache.size });
  if (req.method === 'GET' && url.pathname === '/metrics') return json(res, 200, { ok: true, rate_buckets: rateBuckets.size, blocked_requests: blockedRequests, cache_entries: cache.size, cache_bytes: cacheBytes, cache_backend_errors: cacheBackendErrors });
  if (req.method === 'POST' && url.pathname === '/_edge/cache/purge') {
    if (!ADMIN_TOKEN || !safeEqual(req.headers.authorization?.replace(/^Bearer\s+/, ''), ADMIN_TOKEN)) return json(res, 401, { ok: false, error: 'unauthorized' });
    const tenantId = url.searchParams.get('tenantId');
    if (tenantId && !/^[a-z0-9][a-z0-9_-]{2,63}$/.test(tenantId)) return json(res, 400, { ok: false, error: 'invalid_tenant_id' });
    const purged = await purgeCache(tenantId);
    return json(res, 200, { ok: true, purged_entries: purged, tenant_id: tenantId });
  }
  if (!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method || '')) return json(res, 405, { ok: false, error: 'method_not_allowed' });
  const waf = inspectRequest({ method: req.method, url: req.url, headers: req.headers });
  if (!waf.allowed) { blockedRequests += 1; return json(res, 403, { ok: false, error: 'request_blocked', rule_id: waf.ruleId }); }
  const host = String(req.headers.host || '').toLowerCase().replace(/:\\d+$/, '').replace(/\\.$/, '');
  if (!host || host.includes('/') || host.includes('\\')) return json(res, 400, { ok: false, error: 'invalid_host' });
  if (!allowedPath(url.pathname)) return json(res, 400, { ok: false, error: 'invalid_path' });
  const route = routeFor(host);
  if (!route) return json(res, 421, { ok: false, error: 'unknown_host' });
  const ip = clientIp(req);
  if (!rateAllowed(ip)) return json(res, 429, { ok: false, error: 'rate_limited', retry_after_seconds: Math.ceil(RATE_WINDOW_MS / 1000) });
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY_BYTES) return json(res, 413, { ok: false, error: 'request_too_large' });
  const key = cacheKey(host, req);
  if (req.method === 'GET' && !req.headers.authorization && !req.headers.cookie && route.cacheSeconds > 0) {
    const cached = await cacheGet(key);
    if (cached) {
      res.writeHead(cached.status, { ...cached.headers, 'x-izakhono-cache': 'HIT' });
      return res.end(cached.body);
    }
  }
  let bodyTooLarge = false;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      this.bytes = (this.bytes || 0) + chunk.length;
      if (this.bytes > MAX_BODY_BYTES) { bodyTooLarge = true; callback(Object.assign(new Error('request_too_large'), { statusCode: 413 })); }
      else callback(null, chunk);
    }
  });
  try { await sendUpstream(req, res, host, route, ip, key, limiter); }
  catch (error) {
    if (!res.headersSent) json(res, bodyTooLarge || error.statusCode === 413 ? 413 : error.name === 'AbortError' ? 504 : 502, { ok: false, error: bodyTooLarge || error.statusCode === 413 ? 'request_too_large' : error.name === 'AbortError' ? 'upstream_timeout' : 'upstream_unavailable' });
    else res.destroy(error);
  }
});
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;
async function start() {
  try { await reloadSignedConfigs(); }
  catch (error) { console.error('IZAKHONO EDGE signed configuration load failed:', error.message); process.exitCode = 1; return; }
  if (CONFIG_DIR) {
    setInterval(() => reloadSignedConfigs().catch(error => console.error('IZAKHONO EDGE config reload rejected:', error.message)), CONFIG_RELOAD_MS).unref();
  }
  server.listen(PORT, '0.0.0.0', () => console.log(`IZAKHONO EDGE listening on ${PORT}`));
}
start();
