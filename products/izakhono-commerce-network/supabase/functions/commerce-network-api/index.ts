import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const STORE_IDS = new Set(["style", "home", "beauty", "tech", "lifestyle"]);
const DEFAULT_ORIGINS = new Set([
  "https://style.izakhono.africa",
  "https://home.izakhono.africa",
  "https://beauty.izakhono.africa",
  "https://tech.izakhono.africa",
  "https://lifestyle.izakhono.africa",
  "http://localhost:4173",
]);
const json = (body: unknown, status = 200, origin?: string | null) => {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin",
  });
  if (origin && DEFAULT_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "content-type");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  return new Response(JSON.stringify(body), { status, headers });
};
const validEmail = (value: string) =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && !DEFAULT_ORIGINS.has(origin)) return json({ ok: false, error: "origin_not_allowed" }, 403, origin);
  if (req.method === "OPTIONS") {
    if (!origin || !DEFAULT_ORIGINS.has(origin)) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Vary": "Origin",
    }});
  }

  const url = new URL(req.url);
  const route = url.pathname.split("/").filter(Boolean).at(-1) || "";
  if (req.method === "GET" && route === "health") {
    return json({ ok: true, service: "izakhono-commerce-network", state: "api-ready-catalogue-gated" }, 200, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ ok: false, error: "commerce_api_configuration_incomplete" }, 503, origin);
  }
  const db = createClient(supabaseUrl, serviceRoleKey, { db: { schema: "commerce" } });

  if (req.method === "GET" && route === "stores") {
    const { data, error } = await db.from("storefronts")
      .select("id,name,category,primary_domain,currency,status,checkout_enabled")
      .order("id");
    if (error) return json({ ok: false, error: "storefronts_unavailable" }, 503, origin);
    return json({ ok: true, stores: data || [] }, 200, origin);
  }

  if (req.method === "GET" && route === "catalog") {
    const storeId = url.searchParams.get("store");
    if (!storeId || !STORE_IDS.has(storeId)) return json({ ok: false, error: "valid_store_required" }, 400, origin);
    const { data, error } = await db.from("products")
      .select("id,store_id,supplier_sku,title,description,image_url,currency,retail_price_minor,stock_quantity,sample_order_passed,shipping_verified,returns_verified,suppliers!inner(status)")
      .eq("store_id", storeId)
      .eq("status", "active")
      .eq("sample_order_passed", true)
      .eq("shipping_verified", true)
      .eq("returns_verified", true)
      .eq("suppliers.status", "active")
      .gt("stock_quantity", 0)
      .order("title");
    if (error) return json({ ok: false, error: "catalogue_unavailable" }, 503, origin);
    return json({ ok: true, store: storeId, currency: "ZAR", products: data || [] }, 200, origin);
  }

  if (req.method === "POST" && route === "leads") {
    if (Deno.env.get("COMMERCE_LEADS_ENABLED") !== "true") {
      return json({ ok: false, error: "lead_capture_not_activated" }, 503, origin);
    }
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ ok: false, error: "invalid_request" }, 400, origin);
    if (typeof body.website === "string" && body.website.trim()) {
      return json({ ok: true, accepted: true }, 202, origin);
    }
    const storeId = typeof body.store_id === "string" ? body.store_id : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : null;
    const consent = body.consent === true;
    if (!STORE_IDS.has(storeId) || !validEmail(email) || !consent) {
      return json({ ok: false, error: "valid_store_email_and_consent_required" }, 400, origin);
    }
    const { error } = await db.from("leads").upsert({
      store_id: storeId,
      email,
      name,
      consent_at: new Date().toISOString(),
      source: "storefront",
    }, { onConflict: "store_id,email", ignoreDuplicates: true });
    if (error) return json({ ok: false, error: "lead_capture_failed" }, 503, origin);
    return json({ ok: true, accepted: true }, 201, origin);
  }

  if (req.method === "POST" && route === "checkout") {
    return json({
      ok: false,
      error: "checkout_not_activated",
      reason: "Checkout remains closed until each store has a verified iKhokha merchant connection, active supplier catalogue, shipping/returns evidence and an end-to-end test order.",
      payment_provider: "ikhokha",
      fulfilment_released: false,
    }, 409, origin);
  }

  return json({ ok: false, error: "not_found" }, 404, origin);
});
