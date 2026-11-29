import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("", { status: 204, headers: cors });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  try {
    const auth = req.headers.get("authorization") || "";
    const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!key) return json({ error: "api_key_required" }, 401);

    const base = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!base || !service) return json({ error: "service_unavailable" }, 503);

    const db = createClient(base, service);
    const { data: merchantId, error: authError } = await db.rpc(
      "pay_authenticate_merchant_api_key",
      { p_api_key: key },
    );
    if (authError || !merchantId) return json({ error: "invalid_api_key" }, 401);

    const url = new URL(req.url);
    const parts = url.pathname.replace(/\\/+$/, "").split("/").filter(Boolean);
    const merchantIndex = parts.indexOf("merchants");
    if (merchantIndex < 0 || parts[merchantIndex + 1] !== String(merchantId)) {
      return json({ error: "merchant_scope_mismatch" }, 403);
    }

    const action = parts[merchantIndex + 2] || "summary";
    if (action === "summary") {
      const { data, error } = await db.rpc("pay_merchant_summary", {
        p_merchant_account_id: merchantId,
      });
      if (error) return json({ error: "summary_failed" }, 500);
      return json(data || {});
    }

    if (action === "transactions") {
      const rawLimit = url.searchParams.get("limit");
      const limit = rawLimit === null ? 25 : Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        return json({ error: "invalid_limit", allowed: "1-100" }, 400);
      }
      const { data, error } = await db.rpc("pay_merchant_transactions", {
        p_merchant_account_id: merchantId,
        p_limit: limit,
      });
      if (error) return json({ error: "transactions_failed" }, 500);
      return json({ data: data || [] });
    }

    return json({ error: "not_found" }, 404);
  } catch (_error) {
    // Do not return exception text or database details to API consumers.
    return json({ error: "request_failed" }, 500);
  }
});
