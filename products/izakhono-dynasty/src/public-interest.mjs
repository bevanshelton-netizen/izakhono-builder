const LIMIT = 5;
const WINDOW_MS = 60 * 60 * 1000;
const buckets = new Map();
const NOTICE_VERSION = "2027-01";

function clean(value, max = 500) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max)
    : "";
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}
function allowed(req) {
  const trustedEdgeIp = req.headers.get("cf-connecting-ip");
  const ip = clean(trustedEdgeIp || "shared-unknown", 80);
  const now = Date.now();
  const active = (buckets.get(ip) || []).filter((time) => now - time < WINDOW_MS);
  if (active.length >= LIMIT) {
    buckets.set(ip, active);
    return false;
  }
  active.push(now);
  buckets.set(ip, active);
  if (buckets.size > 5000) buckets.clear();
  return true;
}
async function ensureTable(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS dynasty_interest_leads (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    organization TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    interest_type TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    consent_at TEXT NOT NULL,
    privacy_notice_version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
}

async function readJsonLimited(req, maxBytes) {
  if (!req.body) throw new Error("missing-body");
  const reader = req.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      const error = new Error("body-too-large");
      error.code = "BODY_TOO_LARGE";
      throw error;
    }
    chunks.push(part.value);
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(joined));
}

function enquiryCollectionEnabled(env) {
  return env?.DYNASTY_ENQUIRIES_ENABLED === "true"
    && env?.DYNASTY_PRIVACY_NOTICE_APPROVED === "true"
    && typeof env?.DYNASTY_PRIVACY_CONTACT === "string" && env.DYNASTY_PRIVACY_CONTACT.trim().length > 0
    && typeof env?.DYNASTY_RETENTION_POLICY_VERSION === "string" && env.DYNASTY_RETENTION_POLICY_VERSION.trim().length > 0
    && typeof env?.DYNASTY_PROCESSING_LOCATION === "string" && env.DYNASTY_PROCESSING_LOCATION.trim().length > 0;
}

function validEmail(value) {
  return value.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
export async function dynastyInterestRoute(req, env, url, ownerAuthorized) {
  if (url.pathname === "/api/public/dynasty-interest") {
    if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
    if (!enquiryCollectionEnabled(env)) return json({ ok: false, error: "Private briefing requests are not yet enabled." }, 503);
    const origin = req.headers.get("origin");
    if (origin) { try { if (new URL(origin).origin !== url.origin) return json({ ok: false, error: "Cross-origin request rejected." }, 403); } catch { return json({ ok: false, error: "Invalid origin." }, 403); } }
    if (!(req.headers.get("content-type") || "").toLowerCase().includes("application/json")) return json({ ok: false, error: "Expected JSON." }, 415);
    if (!allowed(req)) return json({ ok: false, error: "Please try again later." }, 429);
    const length = Number(req.headers.get("content-length") || 0);
    if (length > 8000) return json({ ok: false, error: "Request is too large." }, 413);
    let input;
    try { input = await readJsonLimited(req, 8000); }
    catch (error) { return json({ ok: false, error: error?.code === "BODY_TOO_LARGE" ? "Request is too large." : "Expected valid JSON." }, error?.code === "BODY_TOO_LARGE" ? 413 : 400); }
    if (clean(input.website, 160)) return json({ ok: true, reference: "received" }, 202);
    if (input.consent !== true) return json({ ok: false, error: "Please accept the privacy notice before submitting." }, 400);

    const name = clean(input.name, 120);
    const organization = clean(input.organization, 160);
    const email = clean(input.email, 200).toLowerCase();
    const phone = clean(input.phone, 40);
    const interest = clean(input.interest_type, 40);
    const message = clean(input.message, 700);
    const allowedInterests = new Set(["family-office", "business-dynasty", "private-client", "professional-adviser", "other"]);
    if (name.length < 2) return json({ ok: false, error: "Please enter your name." }, 400);
    if (!validEmail(email)) return json({ ok: false, error: "Please enter a valid email address." }, 400);
    if (!allowedInterests.has(interest)) return json({ ok: false, error: "Please select an enquiry type." }, 400);
    if (!env?.DB) return json({ ok: false, error: "Enquiry service is temporarily unavailable." }, 503);

    await ensureTable(env.DB);
    const id = "dyn_" + crypto.randomUUID().replaceAll("-", "");
    const consentAt = new Date().toISOString();
    await env.DB.prepare(`INSERT INTO dynasty_interest_leads
      (id,name,organization,email,phone,interest_type,message,consent_at,privacy_notice_version)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .bind(id, name, organization, email, phone, interest, message, consentAt, NOTICE_VERSION).run();

    return json({ ok: true, reference: id, message: "Your request has been received. The private office will review it." }, 201);
  }

  if (url.pathname === "/api/owner/dynasty-interest") {
    if (req.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
    if (!(await ownerAuthorized())) return json({ ok: false, error: "Unauthorized" }, 401);
    if (!env?.DB) return json({ ok: false, error: "Database unavailable" }, 503);
    await ensureTable(env.DB);
    const rows = await env.DB.prepare(`SELECT id,name,organization,email,phone,interest_type,message,status,created_at
      FROM dynasty_interest_leads ORDER BY created_at DESC LIMIT 200`).all();
    return json({ ok: true, items: rows.results || [] });
  }
  return null;
}
