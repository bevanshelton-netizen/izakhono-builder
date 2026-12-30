import {
  createCustomerSession,
  createCustomerTenant,
  listCustomerTenantMemberships,
  resolveCustomerSession,
  revokeCustomerSession,
  verifyCustomerPassword,
  type CustomerAuthDB,
  type CustomerIdentity,
} from "./customer-auth";

const COOKIE = "__Host-izakhono_customer";
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const MAX_ADDRESS_ATTEMPTS = 40;
const encoder = new TextEncoder();

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const result = new Headers(headers);
  result.set("content-type", "application/json; charset=utf-8");
  result.set("cache-control", "no-store");
  result.set("x-content-type-options", "nosniff");
  return new Response(JSON.stringify(data), { status, headers: result });
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function cookieToken(req: Request): string {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === COOKIE) {
      try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return ""; }
    }
  }
  return "";
}

function sameOrigin(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin");
  if (!origin || origin !== url.origin) return false;
  return req.headers.get("sec-fetch-site") !== "cross-site";
}

/** Reads JSON with a hard streaming byte limit; Content-Length alone is untrusted. */
async function readJsonBody(
  req: Request,
  maxBytes: number,
): Promise<{ ok: true; value: any } | { ok: false; status: 400 | 413 }> {
  const declaredLength = req.headers.get("content-length");
  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength)) return { ok: false, status: 400 };
    if (Number(declaredLength) > maxBytes) return { ok: false, status: 413 };
  }
  if (!req.body) return { ok: false, status: 400 };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) };
  } catch {
    try { await reader.cancel(); } catch { /* stream already closed */ }
    return { ok: false, status: 400 };
  }
}

function sessionCookie(token: string, maxAge: number): string {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

async function customerIdentity(db: CustomerAuthDB, req: Request): Promise<CustomerIdentity | null> {
  const token = cookieToken(req);
  if (!token) return null;
  return resolveCustomerSession(db, token);
}

async function recordAuthAttempt(db: CustomerAuthDB, keyHash: string, now: Date): Promise<number> {
  const windowStart = new Date(now.getTime() - WINDOW_MS).toISOString();
  const nowIso = now.toISOString();
  const row = await db.prepare(
    `INSERT INTO builder_customer_auth_limits(key_hash,window_started_at,attempts,updated_at)
     VALUES(?,?,1,?)
     ON CONFLICT(key_hash) DO UPDATE SET
       attempts=CASE WHEN builder_customer_auth_limits.window_started_at<=? THEN 1 ELSE builder_customer_auth_limits.attempts+1 END,
       window_started_at=CASE WHEN builder_customer_auth_limits.window_started_at<=? THEN excluded.window_started_at ELSE builder_customer_auth_limits.window_started_at END,
       updated_at=excluded.updated_at
     RETURNING attempts`,
  ).bind(keyHash, nowIso, nowIso, windowStart, windowStart).first<{ attempts: number }>();
  return Number(row?.attempts || 1);
}

async function recordCustomerEvent(db: CustomerAuthDB, customerId: string, eventType: string, now: Date): Promise<void> {
  await db.prepare(
    "INSERT INTO builder_customer_events(id,customer_id,event_type,detail,created_at) VALUES(?,?,?,?,?)",
  ).bind(
    "bce_" + crypto.randomUUID().replaceAll("-", ""),
    customerId,
    eventType,
    "",
    now.toISOString(),
  ).run();
}

/** Customer session and tenant-list API. Registration remains disabled until verified email delivery is wired. */
export async function customerAuthRoute(req: Request, env: { DB?: CustomerAuthDB }, url = new URL(req.url)): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/customer/")) return null;
  if (!env.DB) return json({ ok: false, error: "Customer identity service is unavailable." }, 503);

  if (url.pathname === "/api/customer/session" && req.method === "POST") {
    if (!sameOrigin(req, url)) return json({ ok: false, error: "Same-origin request required." }, 403);
    if (!(req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      return json({ ok: false, error: "JSON request body required." }, 415);
    }
    const parsed = await readJsonBody(req, 4096);
    if (parsed.ok === false) return json({ ok: false, error: parsed.status === 413 ? "Request body too large." : "Invalid request body." }, parsed.status);
    const body = parsed.value;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length > 128 || !password) {
      return json({ ok: false, error: "Email or password is incorrect." }, 401);
    }
    const clientAddress = req.headers.get("cf-connecting-ip") || "unknown";
    const now = new Date();
    // Three independent durable buckets prevent IP rotation and email rotation
    // from bypassing account-level and edge-address throttles.
    const [accountAttempts, addressAttempts, pairAttempts] = await Promise.all([
      sha256Hex(`email:${email}`).then(key => recordAuthAttempt(env.DB!, key, now)),
      sha256Hex(`ip:${clientAddress}`).then(key => recordAuthAttempt(env.DB!, key, now)),
      sha256Hex(`pair:${email}\n${clientAddress}`).then(key => recordAuthAttempt(env.DB!, key, now)),
    ]);
    if (accountAttempts > MAX_ATTEMPTS || pairAttempts > MAX_ATTEMPTS || addressAttempts > MAX_ADDRESS_ATTEMPTS) {
      return json({ ok: false, error: "Too many sign-in attempts. Try again in 15 minutes." }, 429, {
        "retry-after": String(Math.ceil(WINDOW_MS / 1000)),
      });
    }
    const customer = await env.DB.prepare(
      "SELECT id,email,display_name,organization,status,password_hash FROM builder_customers WHERE email=? LIMIT 1",
    ).bind(email).first<CustomerIdentity & { password_hash: string }>();
    const valid = Boolean(
      customer
      && customer.status === "active"
      && await verifyCustomerPassword(password, customer.password_hash),
    );
    if (!valid || !customer) return json({ ok: false, error: "Email or password is incorrect." }, 401);

    const session = await createCustomerSession(env.DB, customer.id, now);
    await recordCustomerEvent(env.DB, customer.id, "customer.session.created", now);
    return json({
      ok: true,
      customer: {
        id: customer.id,
        email: customer.email,
        display_name: customer.display_name,
        organization: customer.organization,
      },
      expires_at: session.expiresAt,
    }, 200, { "set-cookie": sessionCookie(session.token, 60 * 60 * 24 * 14) });
  }

  if (url.pathname === "/api/customer/session" && req.method === "GET") {
    const identity = await customerIdentity(env.DB, req);
    if (!identity) return json({ ok: false, error: "Customer session required." }, 401);
    return json({ ok: true, customer: identity });
  }

  if (url.pathname === "/api/customer/session" && req.method === "DELETE") {
    if (!sameOrigin(req, url)) return json({ ok: false, error: "Same-origin request required." }, 403);
    const token = cookieToken(req);
    await revokeCustomerSession(env.DB, token);
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
  }

  if (url.pathname === "/api/customer/tenants" && req.method === "GET") {
    const identity = await customerIdentity(env.DB, req);
    if (!identity) return json({ ok: false, error: "Customer session required." }, 401);
    const tenants = await listCustomerTenantMemberships(env.DB, identity);
    return json({ ok: true, tenants });
  }

  if (url.pathname === "/api/customer/tenants" && req.method === "POST") {
    if (!sameOrigin(req, url)) return json({ ok: false, error: "Same-origin request required." }, 403);
    const identity = await customerIdentity(env.DB, req);
    if (!identity) return json({ ok: false, error: "Customer session required." }, 401);
    if (!(req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      return json({ ok: false, error: "JSON request body required." }, 415);
    }
    const parsed = await readJsonBody(req, 4096);
    if (parsed.ok === false) return json({ ok: false, error: parsed.status === 413 ? "Request body too large." : "Invalid request body." }, parsed.status);
    const body = parsed.value;
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "";
    if (!name) return json({ ok: false, error: "Tenant name is required." }, 400);
    try {
      const tenantId = await createCustomerTenant(env.DB, identity.id, name);
      await recordCustomerEvent(env.DB, identity.id, "customer.tenant.created", new Date());
      return json({ ok: true, tenant_id: tenantId }, 201);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("active, verified customer subscription")) {
        return json({ ok: false, error: "An active Builder subscription is required to create an organization." }, 402);
      }
      throw error;
    }
  }

  return json({ ok: false, error: "Method not allowed." }, 405, { allow: "GET, POST, DELETE" });
}
