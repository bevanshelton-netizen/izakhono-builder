import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createPostgrestFieldStore } from "./postgrest-store.mjs";

const ALLOWED_EVENTS = new Set(["customer.created", "visit.planned", "visit.completed", "order.draft"]);
const ALLOWED_FIELD_ROLES = new Set(["owner", "admin", "manager", "field_rep", "rep"]);
const MAX_BODY = 512 * 1024;
const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const sha256 = value => crypto.createHash("sha256").update(String(value)).digest("hex");
const equal = (a, b) => {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
};
const json = (res, status, value, extraHeaders = {}) => {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...extraHeaders
  });
  res.end(body);
};

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error("request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("invalid JSON body"), { status: 400 }); }
}

function parseStaff(staff) {
  if (Array.isArray(staff)) return staff;
  if (typeof staff === "string" && staff.trim()) {
    try {
      const parsed = JSON.parse(staff);
      return Array.isArray(parsed) ? parsed : parsed.staff || [];
    } catch {
      throw new Error("FIELD_STAFF_JSON must be valid JSON");
    }
  }
  return [];
}

function cookieValue(header, name) {
  let value = "";
  let matches = 0;
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0 || part.slice(0, index).trim() !== name) continue;
    matches++;
    if (matches > 1) return "";
    try {
      value = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return "";
    }
  }
  return value;
}

function parseIdentityMap(value) {
  if (!value) return [];
  let parsed;
  try { parsed = typeof value === "string" ? JSON.parse(value) : value; }
  catch { throw new Error("FIELD_IDENTITY_MAP must be valid JSON"); }
  if (!Array.isArray(parsed)) throw new Error("FIELD_IDENTITY_MAP must be a JSON array");
  for (const [index, row] of parsed.entries()) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new Error(`FIELD_IDENTITY_MAP entry ${index} must be an object`);
    }
    for (const key of ["principal_id", "tenant_id", "entity_id", "platform_id", "role"]) {
      if (typeof row[key] !== "string" || !row[key].trim()) {
        throw new Error(`FIELD_IDENTITY_MAP entry ${index} requires a non-empty string ${key}`);
      }
    }
    if (row.entity_id.trim() === "*" || row.platform_id.trim() === "*") {
      throw new Error(`FIELD_IDENTITY_MAP entry ${index} must use an explicit entity and platform scope`);
    }
    if (!ALLOWED_FIELD_ROLES.has(row.role.trim().toLowerCase())) {
      throw new Error(`FIELD_IDENTITY_MAP entry ${index} has an unsupported FIELD role`);
    }
  }
  return parsed;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim();
    const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
    const host = String(forwardedHost || req.headers.host || "").toLowerCase();
    const protocol = forwardedProto || parsed.protocol.replace(":", "");
    return parsed.host.toLowerCase() === host && protocol === "https" && parsed.protocol === "https:";
  } catch { return false; }
}

function csrfValid(req) {
  const cookie = cookieValue(req.headers.cookie, "__Host-izakhono_csrf");
  const header = req.headers["x-csrf-token"] || "";
  return Boolean(cookie && header && equal(cookie, header));
}

function browserSessionCookies(tokens, csrfValue = crypto.randomBytes(32).toString("base64url")) {
  let accessMaxAge = 900;
  try {
    const payload = JSON.parse(Buffer.from(tokens.access_token.split(".")[1], "base64url").toString("utf8"));
    if (Number.isFinite(payload.exp)) accessMaxAge = Math.max(1, Math.min(86400, Math.floor(payload.exp - Date.now() / 1000)));
  } catch {}
  const refreshMaxAge = Math.max(1, Math.min(31536000, Math.floor((Date.parse(tokens.refresh_token_expires_at) - Date.now()) / 1000)));
  return [
    "__Host-izakhono_session=" + encodeURIComponent(tokens.access_token) + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + accessMaxAge,
    "__Host-izakhono_refresh=" + encodeURIComponent(tokens.refresh_token) + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + refreshMaxAge,
    "__Host-izakhono_csrf=" + csrfValue + "; Path=/; Secure; SameSite=Strict; Max-Age=" + refreshMaxAge
  ];
}

const CLEAR_BROWSER_SESSION_COOKIES = [
  "__Host-izakhono_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
  "__Host-izakhono_refresh=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
  "__Host-izakhono_csrf=; Path=/; Secure; SameSite=Strict; Max-Age=0"
];

export function createFortressResolver({ identityUrl, identityMap, fetchImpl = fetch }) {
  const mappings = parseIdentityMap(identityMap);
  if (!identityUrl) return null;
  return async req => {
    const sessionCookie = cookieValue(req.headers.cookie, "__Host-izakhono_session");
    if (!sessionCookie) return null;
    let response;
    let result;
    try {
      response = await fetchImpl(identityUrl, {
        method: "GET",
        headers: { cookie: "__Host-izakhono_session=" + encodeURIComponent(sessionCookie), accept: "application/json" },
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) return null;
      result = await response.json();
    } catch {
      // Identity-provider failures must never become authenticated FIELD sessions.
      return null;
    }
    const principal = result?.valid === true ? result.principal : null;
    if (typeof principal?.id !== "string" || !principal.id.trim() ||
        typeof principal.tenantId !== "string" || !principal.tenantId.trim()) return null;
    const matchingMappings = mappings.filter(row => row.principal_id === principal.id && row.tenant_id === principal.tenantId);
    if (matchingMappings.length !== 1) return null;
    const [mapping] = matchingMappings;
    if (!mapping.entity_id || !mapping.platform_id || !mapping.role) return null;
    return {
      id: principal.id,
      role: String(mapping.role).toLowerCase(),
      scopes: [{ entity_id: mapping.entity_id, platform_id: mapping.platform_id }],
      auth_source: "fortress",
      tenant_id: principal.tenantId
    };
  };
}

async function actorFor(req, staff, identityResolver) {
  if (identityResolver) return identityResolver(req);
  const authorization = req.headers.authorization || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const tokenHash = sha256(authorization.slice(7));
  return staff.find(row => row.token_sha256 && equal(tokenHash, row.token_sha256)) || null;
}

function allowedScope(actor, entityId, platformId) {
  const scopes = Array.isArray(actor.scopes) ? actor.scopes : [];
  return scopes.some(scope =>
    (scope.entity_id === "*" || scope.entity_id === entityId) &&
    (scope.platform_id === "*" || scope.platform_id === platformId)
  );
}

function validateEvent(event) {
  const eventId = clean(event?.id || event?.eventId);
  const type = clean(event?.type || event?.eventType, 80);
  if (!eventId) return { error: "event id is required" };
  if (!ALLOWED_EVENTS.has(type)) return { error: "event type is not supported" };
  if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) {
    return { error: "event payload must be an object" };
  }
  if (type === "customer.created" && !clean(event.payload.name, 200)) {
    return { error: "customer.created requires a customer name" };
  }
  if (type === "visit.planned" && !clean(event.payload.customerId, 160)) {
    return { error: "visit.planned requires customerId" };
  }
  if (type === "visit.completed" && (!clean(event.payload.customerId, 160) || !clean(event.payload.outcome, 80))) {
    return { error: "visit.completed requires customerId and outcome" };
  }
  if (type === "order.draft") {
    if (!clean(event.payload.customerId, 160) || !Array.isArray(event.payload.lines) || !event.payload.lines.length) {
      return { error: "order.draft requires customerId and at least one line" };
    }
    if (event.payload.status && !["draft_pending_submission", "pending_review", "Draft only", "Pending review"].includes(event.payload.status)) {
      return { error: "order.draft cannot set a confirmed or fulfilled status" };
    }
    let calculatedTotal = 0;
    for (const line of event.payload.lines) {
      const quantity = Number(line.quantity);
      const unitPriceMinor = Number(line.unitPriceMinor);
      const lineTotalMinor = Number(line.lineTotalMinor);
      if (!clean(line.productId, 160) || !Number.isSafeInteger(quantity) || quantity <= 0 ||
          !Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0 ||
          !Number.isSafeInteger(lineTotalMinor) || lineTotalMinor !== quantity * unitPriceMinor) {
        return { error: "order.draft contains an invalid product, quantity or money value" };
      }
      calculatedTotal += lineTotalMinor;
      if (!Number.isSafeInteger(calculatedTotal)) return { error: "order.draft total exceeds safe integer range" };
    }
    if (!Number.isSafeInteger(event.payload.totalMinor) || event.payload.totalMinor !== calculatedTotal) {
      return { error: "order.draft total does not match its line items" };
    }
  }
  return { eventId, type };
}

export function createFieldServer({
  staff = process.env.FIELD_STAFF_JSON || [],
  dataFile = process.env.FIELD_DATA_FILE || path.resolve("field-events.json"),
  fortressAuthApiUrl = process.env.FORTRESS_AUTH_API_URL || "",
  fetchImpl = fetch,
  identityResolver = createFortressResolver({
    identityUrl: process.env.FORTRESS_IDENTITY_SESSION_URL,
    identityMap: process.env.FIELD_IDENTITY_MAP,
    fetchImpl
  }),
  fieldStore = process.env.FIELD_STORAGE_DRIVER === "postgres"
    ? createPostgrestFieldStore({ url: process.env.SUPABASE_URL, serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY, fetchImpl })
    : null
} = {}) {
  const staffRows = parseStaff(staff);
  const authApi = String(fortressAuthApiUrl || "").replace(/\/+$/, "");
  let writeChain = Promise.resolve();
  let transactionChain = Promise.resolve();

  async function serialise(operation) {
    const previous = transactionChain;
    let release;
    transactionChain = new Promise(resolve => { release = resolve; });
    await previous;
    try { return await operation(); }
    finally { release(); }
  }

  async function readStore() {
    try {
      const parsed = JSON.parse(await fs.readFile(dataFile, "utf8"));
      return { events: Array.isArray(parsed.events) ? parsed.events : [], territories: Array.isArray(parsed.territories) ? parsed.territories : [], products: Array.isArray(parsed.products) ? parsed.products : [] };
    } catch (error) {
      if (error.code === "ENOENT") return { events: [], territories: [], products: [] };
      throw error;
    }
  }

  async function writeStore(store) {
    writeChain = writeChain.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(dataFile), { recursive: true });
      const temp = dataFile + "." + process.pid + ".tmp";
      await fs.writeFile(temp, JSON.stringify(store, null, 2), { mode: 0o600 });
      await fs.rename(temp, dataFile);
    });
    return writeChain;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      return json(res, 200, { ok: true, service: "izakhono-field-api", version: "0.1.0" });
    }
    const territoryItemPath = url.pathname.startsWith("/api/field/territories/") && url.pathname.slice("/api/field/territories/".length).length > 0 && !url.pathname.slice("/api/field/territories/".length).includes("/");
    if (!["POST", "GET", "DELETE"].includes(req.method) || (!["/api/field/sync", "/api/field/summary", "/api/field/session", "/api/field/territories", "/api/field/products", "/api/fortress/login", "/api/fortress/logout"].includes(url.pathname) && !territoryItemPath)) {
      return json(res, 404, { error: "not found" });
    }
    try {
      if (req.method === "POST" && url.pathname === "/api/fortress/login") {
        if (!sameOrigin(req)) return json(res, 403, { error: "same-origin HTTPS login required" });
        if (!authApi) return json(res, 503, { error: "FORTRESS authentication adapter is not configured" });
        const credentials = await readBody(req);
        if (!clean(credentials?.email, 320) || typeof credentials?.password !== "string" || !credentials.password) {
          return json(res, 400, { error: "email and password are required" });
        }
        const upstream = await fetchImpl(authApi + "/api/v1/auth/login", {
          method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ email: credentials.email, password: credentials.password, ...(credentials.mfa_code ? { mfa_code: credentials.mfa_code } : {}) }),
          signal: AbortSignal.timeout(10000)
        });
        const tokens = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          const headers = upstream.status === 429 && upstream.headers.get("retry-after") ? { "retry-after": upstream.headers.get("retry-after") } : {};
          return json(res, upstream.status, { error: tokens.detail || "FORTRESS sign-in failed" }, headers);
        }
        if (!tokens.access_token || !tokens.refresh_token || !tokens.refresh_token_expires_at) {
          return json(res, 502, { error: "FORTRESS returned an incomplete session" });
        }
        const cookies = browserSessionCookies(tokens);
        return json(res, 200, { authenticated: true }, { "set-cookie": cookies });
      }
      if (req.method === "POST" && url.pathname === "/api/fortress/logout") {
        if (!sameOrigin(req) || !csrfValid(req)) return json(res, 403, { error: "same-origin CSRF validation failed" });
        const refreshToken = cookieValue(req.headers.cookie, "__Host-izakhono_refresh");
        let revoked = false;
        if (refreshToken && authApi) {
          try {
            const upstream = await fetchImpl(authApi + "/api/v1/auth/logout", {
              method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
              body: JSON.stringify({ refresh_token: refreshToken }), signal: AbortSignal.timeout(10000)
            });
            revoked = upstream.ok;
          } catch {}
        }
        const cookies = CLEAR_BROWSER_SESSION_COOKIES;
        return json(res, revoked || !refreshToken ? 200 : 503, { loggedOut: true, upstreamRevoked: revoked }, { "set-cookie": cookies });
      }
      let refreshedCookies = null;
      let actor = await actorFor(req, staffRows, identityResolver);
      if (!actor && req.method === "GET" && url.pathname === "/api/field/session") {
        const refreshToken = cookieValue(req.headers.cookie, "__Host-izakhono_refresh");
        if (refreshToken && authApi) {
          const refreshed = await fetchImpl(authApi + "/api/v1/auth/refresh", {
            method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ refresh_token: refreshToken }), signal: AbortSignal.timeout(10000)
          });
          if (refreshed.ok) {
            const tokens = await refreshed.json();
            if (tokens.access_token && tokens.refresh_token && tokens.refresh_token_expires_at) {
              const csrf = cookieValue(req.headers.cookie, "__Host-izakhono_csrf") || crypto.randomBytes(32).toString("base64url");
              refreshedCookies = browserSessionCookies(tokens, csrf);
              const refreshedCookieHeader = "__Host-izakhono_session=" + encodeURIComponent(tokens.access_token) +
                "; __Host-izakhono_refresh=" + encodeURIComponent(tokens.refresh_token) +
                "; __Host-izakhono_csrf=" + csrf;
              actor = await actorFor({ ...req, headers: { ...req.headers, cookie: refreshedCookieHeader } }, staffRows, identityResolver);
            }
          } else if (refreshed.status === 401) {
            refreshedCookies = CLEAR_BROWSER_SESSION_COOKIES;
          } else {
            return json(res, 503, { error: "FORTRESS session refresh is temporarily unavailable" });
          }
        }
      }
      if (!actor) return json(res, 401, { error: "unauthorized" }, refreshedCookies ? { "set-cookie": refreshedCookies } : {});

      const role = clean(actor.role, 40).toLowerCase();
      if (req.method === "GET" && url.pathname === "/api/field/session") {
        if (actor.auth_source !== "fortress") return json(res, 401, { error: "IZAKHONO ONE session required" });
        const scope = (Array.isArray(actor.scopes) ? actor.scopes : [])[0] || {};
        return json(res, 200, {
          authenticated: true, principalId: actor.id, tenantId: actor.tenant_id,
          role, entityId: scope.entity_id, platformId: scope.platform_id,
          authSource: "FORTRESS"
        }, refreshedCookies ? { "set-cookie": refreshedCookies } : {});
      }
      const entityId = clean(req.headers["x-entity-id"], 120);
      const platformId = clean(req.headers["x-platform-id"], 120);
      if (!entityId || !platformId) return json(res, 400, { error: "X-Entity-ID and X-Platform-ID are required" });
      if (!allowedScope(actor, entityId, platformId)) return json(res, 403, { error: "tenant scope denied" });
      const scope = { tenant_id: clean(actor.tenant_id || actor.tenantId, 160), entity_id: entityId, platform_id: platformId };
      if (fieldStore && !scope.tenant_id) return json(res, 403, { error: "authenticated tenant identity required for durable FIELD storage" });
      if (url.pathname === "/api/field/products") {
        if (req.method === "GET") {
          if (!["owner", "admin", "manager", "field_rep", "rep"].includes(role)) return json(res, 403, { error: "field catalogue permission required" });
          const store = fieldStore ? null : await readStore();
          const products = fieldStore
            ? await fieldStore.listProducts(scope)
            : store.products.filter(row => row.entity_id === entityId && row.platform_id === platformId && row.active !== false)
                .map(({ entity_id, platform_id, ...row }) => row);
          return json(res, 200, { products, note: "Catalogue prices and stock quantities are maintained snapshots; no live ERP or warehouse connection is implied." });
        }
        if (req.method === "POST") {
          if (!["owner", "admin", "manager"].includes(role)) return json(res, 403, { error: "manager catalogue permission required" });
          if (actor.auth_source === "fortress" && (!sameOrigin(req) || !csrfValid(req))) return json(res, 403, { error: "same-origin CSRF validation failed" });
          const body = await readBody(req);
          const sku = clean(body?.sku, 80);
          const name = clean(body?.name, 160);
          const currency = clean(body?.currency || "ZAR", 3).toUpperCase();
          const priceMinor = body?.priceMinor;
          const stockOnHand = body?.stockOnHand === null || body?.stockOnHand === undefined || body?.stockOnHand === "" ? null : body.stockOnHand;
          if (!sku || !name) return json(res, 400, { error: "product SKU and name are required" });
          if (!/^[A-Z]{3}$/.test(currency)) return json(res, 400, { error: "currency must be a three-letter ISO code" });
          if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) return json(res, 400, { error: "priceMinor must be a non-negative integer in minor currency units" });
          if (stockOnHand !== null && (!Number.isSafeInteger(stockOnHand) || stockOnHand < 0)) return json(res, 400, { error: "stockOnHand must be a non-negative integer or null" });
          const product = {
            id: crypto.randomUUID(), sku, name, currency, priceMinor, stockOnHand,
            active: true, source: "manager-maintained",
            createdBy: clean(actor.id || actor.name, 120), createdAt: new Date().toISOString()
          };
          let result;
          if (fieldStore) {
            try { result = { product: await fieldStore.createProduct(scope, product) }; }
            catch (error) { if (error.status === 409) result = { conflict: true }; else throw error; }
          } else {
            result = await serialise(async () => {
              const store = await readStore();
              const duplicate = store.products.some(row => row.entity_id === entityId && row.platform_id === platformId && row.sku.toLowerCase() === sku.toLowerCase());
              if (duplicate) return { conflict: true };
              store.products.push({ ...product, entity_id: entityId, platform_id: platformId });
              await writeStore(store);
              return { product };
            });
          }
          if (result.conflict) return json(res, 409, { error: "SKU already exists in this entity/platform" });
          return json(res, 201, { product: result.product });
        }
        return json(res, 405, { error: "method not allowed" });
      }
      if (url.pathname === "/api/field/territories" || territoryItemPath) {
        if (!["owner", "admin", "manager"].includes(role)) return json(res, 403, { error: "manager territory permission required" });
        const fortressWrite = actor.auth_source === "fortress" && req.method !== "GET";
        if (fortressWrite && (!sameOrigin(req) || !csrfValid(req))) return json(res, 403, { error: "same-origin CSRF validation failed" });
        if (req.method === "GET" && url.pathname === "/api/field/territories") {
          const store = fieldStore ? null : await readStore();
          const territories = fieldStore
            ? await fieldStore.listTerritories(scope)
            : store.territories.filter(row => row.entity_id === entityId && row.platform_id === platformId)
                .map(({ entity_id, platform_id, ...row }) => row);
          return json(res, 200, { territories });
        }
        if (req.method === "POST" && url.pathname === "/api/field/territories") {
          const body = await readBody(req);
          const name = clean(body?.name, 80);
          const repId = clean(body?.repId, 120);
          const polygon = body?.polygon;
          const start = body?.startLocation;
          if (!name || !repId) return json(res, 400, { error: "territory name and representative ID are required" });
          if (!Array.isArray(polygon) || polygon.length < 3 || polygon.length > 500 ||
              polygon.some(pair => !Array.isArray(pair) || pair.length !== 2 ||
                !Number.isFinite(pair[0]) || pair[0] < -180 || pair[0] > 180 ||
                !Number.isFinite(pair[1]) || pair[1] < -90 || pair[1] > 90)) {
            return json(res, 400, { error: "polygon must contain 3-500 valid [longitude, latitude] pairs" });
          }
          if (start !== null && start !== undefined &&
              (!Number.isFinite(start.latitude) || start.latitude < -90 || start.latitude > 90 ||
               !Number.isFinite(start.longitude) || start.longitude < -180 || start.longitude > 180)) {
            return json(res, 400, { error: "starting location must contain valid latitude and longitude" });
          }
          const territory = {
            id: crypto.randomUUID(), name, repId, polygon,
            startLocation: start || null, active: true,
            createdBy: clean(actor.id || actor.name, 120),
            createdAt: new Date().toISOString()
          };
          let result;
          if (fieldStore) {
            try { result = { territory: await fieldStore.createTerritory(scope, territory) }; }
            catch (error) { if (error.status === 409) result = { conflict: true }; else throw error; }
          } else {
            result = await serialise(async () => {
              const store = await readStore();
              const scoped = store.territories.filter(row => row.entity_id === entityId && row.platform_id === platformId);
              if (scoped.some(row => row.name.toLowerCase() === name.toLowerCase())) return { conflict: true };
              store.territories.push({ ...territory, entity_id: entityId, platform_id: platformId });
              await writeStore(store);
              return { territory };
            });
          }
          if (result.conflict) return json(res, 409, { error: "territory name already exists in this scope" });
          return json(res, 201, { territory: result.territory });
        }
        const territoryId = decodeURIComponent(url.pathname.split("/").pop());
        if (req.method === "DELETE" && url.pathname !== "/api/field/territories") {
          const deleted = fieldStore ? await fieldStore.deleteTerritory(scope, territoryId) : await serialise(async () => {
            const store = await readStore();
            const index = store.territories.findIndex(row => row.id === territoryId && row.entity_id === entityId && row.platform_id === platformId);
            if (index < 0) return false;
            store.territories.splice(index, 1);
            await writeStore(store);
            return true;
          });
          if (!deleted) return json(res, 404, { error: "territory not found" });
          return json(res, 200, { deleted: true, territoryId });
        }
        return json(res, 405, { error: "method not allowed" });
      }
      if (req.method === "GET" && url.pathname === "/api/field/summary") {
        if (!["owner", "admin", "manager"].includes(role)) return json(res, 403, { error: "manager reporting permission required" });
        const store = fieldStore ? null : await readStore();
        const scoped = fieldStore
          ? await fieldStore.listEvents(scope)
          : store.events.filter(row => row.entity_id === entityId && row.platform_id === platformId);
        const byType = Object.fromEntries([...ALLOWED_EVENTS].map(type => [type, scoped.filter(row => row.event_type === type).length]));
        const orders = scoped.filter(row => row.event_type === "order.draft");
        const orderDraftValueMinor = orders.reduce((sum, row) => {
          const amount = Number(row.payload?.totalMinor);
          return Number.isSafeInteger(amount) && amount >= 0 && Number.isSafeInteger(sum + amount) ? sum + amount : sum;
        }, 0);
        const reps = new Set(scoped.map(row => row.actor_id).filter(Boolean));
        return json(res, 200, {
          entityId, platformId, generatedAt: new Date().toISOString(),
          eventCount: scoped.length, activeRepCount: reps.size,
          plannedVisitCount: byType["visit.planned"],
          completedVisitCount: byType["visit.completed"],
          customerCreatedCount: byType["customer.created"],
          orderDraftCount: orders.length, orderDraftValueMinor,
          eventCounts: byType,
          note: "Figures reflect events accepted by FIELD only; order drafts are not confirmed sales."
        });
      }
      if (req.method !== "POST" || url.pathname !== "/api/field/sync") return json(res, 404, { error: "not found" });
      if (actor.auth_source === "fortress" && (!sameOrigin(req) || !csrfValid(req))) {
        return json(res, 403, { error: "same-origin CSRF validation failed" });
      }
      if (!["owner", "admin", "manager", "field_rep", "rep"].includes(role)) {
        return json(res, 403, { error: "field sync permission denied" });
      }
      const body = await readBody(req);
      if (!Array.isArray(body.events) || body.events.length > 100) {
        return json(res, 400, { error: "events must be an array containing no more than 100 items" });
      }
      const processEvents = async () => {
        const store = fieldStore ? null : await readStore();
        const accepted = [];
        const duplicates = [];
        const rejected = [];
        const validEvents = [];
        for (const event of body.events) {
          const valid = validateEvent(event);
          if (valid.error) {
            rejected.push({ id: clean(event?.id || event?.eventId) || null, reason: valid.error });
            continue;
          }
          if (fieldStore) {
            validEvents.push({ id: valid.eventId, type: valid.type, payload: event.payload });
            continue;
          }
          const duplicate = store.events.some(row => row.entity_id === entityId && row.platform_id === platformId && row.event_id === valid.eventId);
          if (duplicate) { duplicates.push(valid.eventId); continue; }
          store.events.push({ entity_id: entityId, platform_id: platformId, event_id: valid.eventId,
            event_type: valid.type, actor_id: clean(actor.id || actor.name, 120), payload: event.payload,
            received_at: new Date().toISOString(), state: "accepted" });
          accepted.push(valid.eventId);
        }
        if (fieldStore && validEvents.length) {
          const inserted = await fieldStore.syncEvents(scope, validEvents, clean(actor.id || actor.name, 120));
          const insertedIds = new Set(inserted.map(row => row.event_id));
          for (const event of validEvents) (insertedIds.has(event.id) ? accepted : duplicates).push(event.id);
        } else if (accepted.length) await writeStore(store);
        return { accepted, duplicates, rejected, note: "Order events are accepted as drafts only; this API does not submit orders to an ERP." };
      };
      const result = fieldStore ? await processEvents() : await serialise(processEvents);
      return json(res, 200, result);
    } catch (error) {
      return json(res, error.status || 500, { error: error.status ? error.message : "internal server error" });
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 8091);
  const host = process.env.HOST || "127.0.0.1";
  const server = createFieldServer();
  server.listen(port, host, () => process.stdout.write("IZAKHONO FIELD API listening on " + host + ":" + port + "\n"));
}
