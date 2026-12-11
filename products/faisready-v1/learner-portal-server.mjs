import http from "node:http";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { createFaisReadyProductionRuntime } from "./faisready-production-runtime.mjs";
import { FaisReadyCoreLearnerAuth } from "./faisready-core-learner-auth.mjs";
import { FaisReadyLearnerPortal, FileSystemFaisReadyCourseStore } from "./faisready-learner-portal.mjs";
import { FaisReadyNotificationReconciler } from "./faisready-notification-reconciler.mjs";

const { Pool } = pg;
const PORT = Number(process.env.PORT || 8081);
const DATABASE_URL = process.env.DATABASE_URL;
const CORE_URL = process.env.FAISREADY_CORE_ENDPOINT || "http://izakhono-core:8787";
const LEARNER_PROJECT_KEY = process.env.FAISREADY_LEARNER_CORE_PROJECT_KEY;
const OWNER_PROJECT_KEY = process.env.FAISREADY_CORE_PROJECT_KEY;
const OWNER_PROJECT_ID = process.env.FAISREADY_CORE_PROJECT || "faisready";
const CONTENT_ROOT = process.env.FAISREADY_COURSE_CONTENT_ROOT || "/opt/izakhono/private/faisready";
const MANIFEST_PATH = process.env.FAISREADY_COURSE_MANIFEST_PATH || `${CONTENT_ROOT}/manifest.json`;
const ALLOWED_ORIGINS = new Set((process.env.FAISREADY_ALLOWED_ORIGINS || "https://faisready.co.za,https://www.faisready.co.za").split(",").map(x => x.trim()).filter(Boolean));

if (!DATABASE_URL) throw new Error("DATABASE_URL is required");
if (!LEARNER_PROJECT_KEY) throw new Error("FAISREADY_LEARNER_CORE_PROJECT_KEY is required");
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error("PORT is invalid");

const pool = new Pool({ connectionString: DATABASE_URL, max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
const runtime = createFaisReadyProductionRuntime({ db: pool });
const auth = new FaisReadyCoreLearnerAuth({
  coreUrl: CORE_URL,
  projectKey: LEARNER_PROJECT_KEY,
  projectId: process.env.FAISREADY_LEARNER_CORE_PROJECT || "faisready-learners",
});
const ownerAuth = OWNER_PROJECT_KEY ? new FaisReadyCoreLearnerAuth({
  coreUrl: CORE_URL,
  projectKey: OWNER_PROJECT_KEY,
  projectId: OWNER_PROJECT_ID,
}) : null;
let manifest = {};
try {
  manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
const courseStore = new FileSystemFaisReadyCourseStore({ root: CONTENT_ROOT, manifest });
const portal = new FaisReadyLearnerPortal({
  auth,
  fulfillment: runtime.fulfillment,
  store: runtime.store,
  courseStore,
});

const notificationReconciler = new FaisReadyNotificationReconciler({
  store: runtime.store,
  notifier: runtime.notifier,
});
let reconciliationRunning = false;
async function reconcileMailOutcomes() {
  if (reconciliationRunning) return;
  reconciliationRunning = true;
  try {
    const result = await notificationReconciler.runOnce(50);
    if (result.accepted || result.failed) console.log("FAISReady mail delivery reconciliation", result);
  } catch (error) {
    console.error("FAISReady mail reconciliation unavailable", error?.name || "Error");
  } finally {
    reconciliationRunning = false;
  }
}
const reconciliationTimer = setInterval(reconcileMailOutcomes, 60_000);
reconciliationTimer.unref?.();
void reconcileMailOutcomes();

function cookies(req) {
  const out = {};
  for (const item of String(req.headers.cookie || "").split(";")) {
    const index = item.indexOf("=");
    if (index < 1) continue;
    out[item.slice(0, index).trim()] = item.slice(index + 1).trim();
  }
  return out;
}
function bearer(req) {
  const value = String(req.headers.authorization || "");
  return value.startsWith("Bearer ") ? value.slice(7) : "";
}
function json(res, status, data, headers = {}) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    ...headers,
  });
  res.end(JSON.stringify(data));
}
function sessionCookies(result) {
  const access = String(result.access_token || "");
  const refresh = String(result.refresh_token || "");
  if (!access || !refresh) throw new Error("Core Auth returned an incomplete learner session");
  return [
    `faisready_access=${access}; Path=/api/learner; HttpOnly; Secure; SameSite=Lax; Max-Age=900`,
    `faisready_refresh=${refresh}; Path=/api/learner; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
  ];
}
function clearSessionCookies() {
  return [
    "faisready_access=; Path=/api/learner; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
    "faisready_refresh=; Path=/api/learner; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
  ];
}
function originHeaders(req) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) throw Object.assign(new Error("Origin not allowed"), { status: 403 });
  return origin ? {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "vary": "Origin",
  } : {};
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Invalid JSON body"), { status: 400 }); }
}
async function sessionFor(req, res) {
  const jar = cookies(req);
  let accessToken = jar.faisready_access || "";
  let user = await auth.resolveSession(accessToken);
  if (user) return { accessToken, refreshToken: jar.faisready_refresh || "", user };
  const refreshToken = jar.faisready_refresh || "";
  if (!refreshToken) throw Object.assign(new Error("Learner sign-in required"), { status: 401 });
  let renewed;
  try { renewed = await auth.refresh(refreshToken); }
  catch { throw Object.assign(new Error("Learner session expired; sign in again"), { status: 401 }); }
  const headers = { "set-cookie": sessionCookies(renewed) };
  user = await auth.resolveSession(renewed.access_token);
  if (!user) throw Object.assign(new Error("Learner session could not be renewed"), { status: 401 });
  res.setHeader("set-cookie", headers["set-cookie"]);
  return { accessToken: renewed.access_token, refreshToken: renewed.refresh_token, user };
}

const server = http.createServer(async (req, res) => {
  let headers = {};
  try {
    headers = originHeaders(req);
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...headers, "cache-control": "no-store" });
      return res.end();
    }
    const url = new URL(req.url || "/", "http://faisready.local");
    if (req.method === "GET" && url.pathname === "/healthz") {
      await pool.query("select 1");
      return json(res, 200, {
        ok: true,
        service: "faisready-learner-api",
        learner_auth: "izakhono-core",
        course_content_configured: Object.keys(manifest).length > 0,
      }, headers);
    }

    if (req.method === "POST" && url.pathname === "/api/learner/signup") {
      const body = await readJson(req);
      const result = await auth.signup({ email: body.email, password: body.password });
      return json(res, 201, { ok: true, user: result.user || { email: body.email } }, { ...headers, "set-cookie": sessionCookies(result) });
    }
    if (req.method === "POST" && url.pathname === "/api/learner/signin") {
      const body = await readJson(req);
      const result = await auth.signin({ email: body.email, password: body.password });
      return json(res, 200, { ok: true, user: result.user || { email: body.email } }, { ...headers, "set-cookie": sessionCookies(result) });
    }
    if (req.method === "POST" && url.pathname === "/api/learner/signout") {
      const jar = cookies(req);
      let accessToken = jar.faisready_access || bearer(req);
      let refreshToken = jar.faisready_refresh || "";
      if (refreshToken) {
        try {
          if (!await auth.resolveSession(accessToken)) {
            const renewed = await auth.refresh(refreshToken);
            accessToken = renewed.access_token;
            refreshToken = renewed.refresh_token;
          }
          await auth.signout({ accessToken, refreshToken });
        } catch {
          return json(res, 503, { ok: false, error: "session_revocation_unavailable" }, { ...headers, "set-cookie": clearSessionCookies() });
        }
      }
      return json(res, 200, { ok: true }, { ...headers, "set-cookie": clearSessionCookies() });
    }

    if (url.pathname === "/api/owner/fulfillment-exceptions" ||
        /^\\/api\\/owner\\/fulfillment-exceptions\\/[A-Za-z0-9_-]{1,80}\\/retry$/.test(url.pathname)) {
      if (!ownerAuth) return json(res, 503, { ok: false, error: "owner_auth_not_provisioned" }, headers);
      const owner = await ownerAuth.resolveSession(bearer(req));
      if (!owner) return json(res, 401, { ok: false, error: "owner_sign_in_required" }, headers);
      if (owner.user_metadata?.role !== "owner" || owner.user_metadata?.platform !== "faisready") {
        return json(res, 403, { ok: false, error: "owner_role_required" }, headers);
      }
      if (req.method === "GET" && url.pathname === "/api/owner/fulfillment-exceptions") {
        const rows = await runtime.store.listOpenOwnerExceptions(50);
        return json(res, 200, {
          ok: true,
          exceptions: rows.map(item => ({
            entitlementId: item.entitlement_id,
            paymentReference: item.payment_reference,
            exceptionType: item.exception_type,
            createdAt: item.created_at,
            deliveryStatus: item.detail?.deliveryStatus || (String(item.exception_type).includes("_failed") ? "failed" : "unknown"),
            errorClass: item.detail?.errorClass || null,
            canRetry: ["failed", "bounced"].includes(item.detail?.deliveryStatus) || String(item.exception_type).includes("_failed"),
          })),
        }, headers);
      }
      const retryMatch = req.method === "POST"
        ? url.pathname.match(/^\\/api\\/owner\\/fulfillment-exceptions\\/([A-Za-z0-9_-]{1,80})\\/retry$/)
        : null;
      if (retryMatch) {
        const entitlementId = retryMatch[1];
        const rows = await runtime.store.listOpenOwnerExceptions(200);
        const exception = rows.find(item => item.entitlement_id === entitlementId);
        const canRetry = exception && (
          ["failed", "bounced"].includes(exception.detail?.deliveryStatus) ||
          String(exception.exception_type).includes("_failed")
        );
        if (!canRetry) return json(res, 409, { ok: false, error: "delivery_failure_not_confirmed" }, headers);
        const result = await runtime.fulfillment.retryFailedNotification(entitlementId);
        return json(res, 200, { ok: true, result }, headers);
      }
    }

    if (req.method === "POST" && url.pathname === "/api/learner/activate") {
      const session = await sessionFor(req, res);
      const body = await readJson(req);
      const result = await portal.activate({ accessToken: session.accessToken, activationCode: body.activationCode });
      return json(res, result.activated ? 200 : 400, { ok: result.activated, ...result }, headers);
    }
    if (req.method === "GET" && url.pathname === "/api/learner/me") {
      const session = await sessionFor(req, res);
      const result = await portal.listCourses({ accessToken: session.accessToken });
      return json(res, 200, { ok: true, ...result }, headers);
    }
    const contentMatch = req.method === "GET" ? url.pathname.match(/^\/api\/learner\/courses\/([A-Za-z0-9_-]{1,40})\/content$/) : null;
    if (contentMatch) {
      const session = await sessionFor(req, res);
      const asset = await portal.getCourseAsset({ accessToken: session.accessToken, courseId: contentMatch[1] });
      res.writeHead(200, {
        ...headers,
        "content-type": asset.contentType,
        "content-disposition": `attachment; filename="${asset.filename}"`,
        "content-length": String(asset.body.length),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "same-origin",
      });
      return res.end(asset.body);
    }
    return json(res, 404, { ok: false, error: "not_found" }, headers);
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status >= 500) console.error("FAISReady learner API request failed", error?.name || "Error");
    return json(res, status, { ok: false, error: status >= 500 ? "service_unavailable" : error.message }, headers);
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`FAISReady learner API listening on port ${PORT}`);
});

async function shutdown() {
  clearInterval(reconciliationTimer);
  server.close();
  await pool.end();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
