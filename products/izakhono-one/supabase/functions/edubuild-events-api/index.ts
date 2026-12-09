import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const WORKSPACE = "edubuild-shelton-campuses";
const LEGAL_ENTITY = "EDU-BUILD INSTITUTE SHELTON CAMPUSES";
const STATUSES = new Set([
  "draft", "review", "approved_for_development", "approved_for_delivery",
  "revision_required", "deferred", "declined", "cancelled"
]);
const EDITABLE_FIELDS = new Set([
  "date", "date_note", "title", "audience", "concept", "format",
  "revenue", "costs", "delivery", "risks", "measures", "recommendation"
]);
const ORIGINS = new Set([
  "https://izakhono-one.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  ...(Deno.env.get("EDUBUILD_ALLOWED_ORIGINS") || "").split(",").map(x => x.trim()).filter(Boolean)
]);

const url = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function response(data: unknown, status = 200, origin = "") {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "vary": "Origin"
  };
  if (origin && ORIGINS.has(origin)) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-headers"] = "authorization, apikey, content-type";
    headers["access-control-allow-methods"] = "POST, OPTIONS";
  }
  return new Response(JSON.stringify(data), { status, headers });
}
function cleanText(value: unknown, max = 1200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function cleanArray(value: unknown) {
  if (!Array.isArray(value)) return null;
  return value.slice(0, 30).map(item => cleanText(item, 500)).filter(Boolean);
}
function fail(message: string, status = 400, origin = "") {
  return response({ ok: false, error: message }, status, origin);
}
async function authenticate(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7);
  if (!token || !url || !anonKey || !serviceKey) return null;
  const verifier = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } }
  });
  const { data, error } = await verifier.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) return null;
  const { data: membership, error: membershipError } = await admin
    .from("edubuild_workspace_members")
    .select("workspace_id,user_id,role,active")
    .eq("workspace_id", WORKSPACE)
    .eq("user_id", data.user.id)
    .eq("active", true)
    .maybeSingle();
  if (membershipError || !membership) return null;
  return { user: data.user, role: membership.role as string };
}
async function writeAudit(eventId: string, actorId: string, action: string, detail: Record<string, unknown>) {
  const { error } = await admin.from("edubuild_event_audit").insert({
    workspace_id: WORKSPACE,
    event_id: eventId,
    actor_user_id: actorId,
    action,
    detail_json: detail
  });
  if (error) throw error;
}
async function getProposal(id: string) {
  const { data, error } = await admin.from("edubuild_event_proposals")
    .select("id,workspace_id,legal_entity,title,event_date,proposal_json,status,version,created_at,updated_at")
    .eq("workspace_id", WORKSPACE).eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") {
    if (origin && !ORIGINS.has(origin)) return new Response("origin denied", { status: 403 });
    return new Response("ok", { headers: {
      ...(origin ? { "access-control-allow-origin": origin } : {}),
      "access-control-allow-headers": "authorization, apikey, content-type",
      "access-control-allow-methods": "POST, OPTIONS",
      "vary": "Origin"
    }});
  }
  if (origin && !ORIGINS.has(origin)) return fail("Origin not allowed", 403);
  if (req.method !== "POST") return fail("POST only", 405, origin);
  if (!url || !anonKey || !serviceKey) return fail("Workspace API is not configured", 503, origin);

  const identity = await authenticate(req);
  if (!identity) return fail("This account has not been authorised for the EDU-BUILD workspace.", 403, origin);

  let body: any;
  try { body = await req.json(); } catch { return fail("Invalid JSON request", 400, origin); }
  const action = cleanText(body.action, 40);

  try {
    if (action === "whoami") {
      return response({ ok: true, workspace: WORKSPACE, legal_entity: LEGAL_ENTITY, user: {
        id: identity.user.id, email: identity.user.email || "", role: identity.role
      }}, 200, origin);
    }
    if (action === "list") {
      const { data, error } = await admin.from("edubuild_event_proposals")
        .select("id,title,event_date,status,version,updated_at,proposal_json")
        .eq("workspace_id", WORKSPACE).order("event_date", { ascending: true });
      if (error) throw error;
      return response({ ok: true, events: data || [] }, 200, origin);
    }
    if (action === "get") {
      const id = cleanText(body.id, 40);
      const proposal = await getProposal(id);
      if (!proposal) return fail("Proposal not found", 404, origin);
      const { data: audit, error } = await admin.from("edubuild_event_audit")
        .select("action,detail_json,created_at,actor_user_id")
        .eq("workspace_id", WORKSPACE).eq("event_id", id)
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return response({ ok: true, proposal, audit: audit || [] }, 200, origin);
    }
    if (action === "update") {
      if (!["owner", "editor"].includes(identity.role)) return fail("Read-only workspace role", 403, origin);
      const id = cleanText(body.id, 40);
      const current = await getProposal(id);
      if (!current) return fail("Proposal not found", 404, origin);
      const changes = body.changes && typeof body.changes === "object" ? body.changes : {};
      const next = { ...(current.proposal_json || {}) };
      const changedFields: string[] = [];
      for (const [key, value] of Object.entries(changes)) {
        if (!EDITABLE_FIELDS.has(key)) continue;
        if (["revenue", "costs", "delivery", "risks", "measures"].includes(key)) {
          const cleaned = cleanArray(value);
          if (cleaned) { next[key] = cleaned; changedFields.push(key); }
        } else {
          const cleaned = cleanText(value, key === "concept" || key === "recommendation" ? 3000 : 1000);
          if (cleaned) { next[key] = cleaned; changedFields.push(key); }
        }
      }
      if (!changedFields.length) return fail("No valid proposal changes supplied", 400, origin);
      const eventDate = cleanText(next.date || current.event_date, 10);
      const { data, error } = await admin.from("edubuild_event_proposals").update({
        title: cleanText(next.title || current.title, 180),
        event_date: eventDate.length === 10 && !Number.isNaN(Date.parse(eventDate)) && new Date(eventDate + "T00:00:00Z").toISOString().slice(0, 10) === eventDate ? eventDate : current.event_date,
        proposal_json: next,
        status: ["draft", "review"].includes(current.status) ? current.status : "revision_required",
        version: current.version + 1,
        updated_by: identity.user.id,
        updated_at: new Date().toISOString()
      }).eq("workspace_id", WORKSPACE).eq("id", id).eq("version", current.version)
        .select("id,title,event_date,proposal_json,status,version,updated_at").single();
      if (error) throw error;
      await writeAudit(id, identity.user.id, "proposal.updated", { changed_fields: changedFields, previous_status: current.status, new_status: data.status, previous_proposal: current.proposal_json, version: data.version });
      return response({ ok: true, proposal: data }, 200, origin);
    }
    if (action === "decision") {
      if (identity.role !== "owner") return fail("Only the authorised EDU-BUILD owner can record proposal decisions.", 403, origin);
      const id = cleanText(body.id, 40);
      const status = cleanText(body.status, 40);
      const note = cleanText(body.note, 1200);
      if (!STATUSES.has(status)) return fail("Unsupported decision state", 400, origin);
      const current = await getProposal(id);
      if (!current) return fail("Proposal not found", 404, origin);
      if (status === "approved_for_delivery") {
        const gate = body.delivery_gate && typeof body.delivery_gate === "object" ? body.delivery_gate : {};
        const required = ["budget_approved","break_even_calculated","supplier_quotes_verified","venue_capacity_verified","safety_compliance_checked","refund_terms_approved","cash_funding_confirmed"];
        const missing = required.filter(key => gate[key] !== true);
        if (missing.length) return fail("Delivery approval blocked. Complete every delivery gate.", 409, origin);
      }
      const { data, error } = await admin.from("edubuild_event_proposals").update({
        status, version: current.version + 1, updated_by: identity.user.id, updated_at: new Date().toISOString()
      }).eq("workspace_id", WORKSPACE).eq("id", id).eq("version", current.version)
        .select("id,title,event_date,proposal_json,status,version,updated_at").single();
      if (error) throw error;
      await writeAudit(id, identity.user.id, "decision." + status, { previous_status: current.status, note, version: data.version, delivery_gate: status === "approved_for_delivery" ? body.delivery_gate : undefined });
      return response({ ok: true, proposal: data }, 200, origin);
    }
    return fail("Unknown action", 404, origin);
  } catch (error) {
    console.error("EDU-BUILD events API error", error);
    return fail("The workspace could not complete this request. No action should be assumed successful.", 500, origin);
  }
});
