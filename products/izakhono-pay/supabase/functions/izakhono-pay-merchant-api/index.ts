import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isAllowedOrigin, isUuid, parseTransactionLimit } from "./helpers.mjs";

const allowedOrigin = (Deno.env.get("IZAKHONO_PAY_MERCHANT_DASHBOARD_ORIGIN") || "https://pay.izakhono.africa").trim();
const json = (body: unknown, status = 200, origin?: string | null) => {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  });
  if (origin && origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  return new Response(JSON.stringify(body), { status, headers });
};

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin, allowedOrigin)) return json({ error: "origin_not_allowed" }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin || allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  }});
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405, origin);

  try {
    const authorization = req.headers.get("authorization") || "";
    const apiKey = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!apiKey) return json({ error: "api_key_required" }, 401, origin);

    const base = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!base || !service) return json({ error: "merchant_api_unavailable" }, 503, origin);

    const db = createClient(base, service);
    const { data: merchantId, error: authError } = await db.rpc(
      "pay_authenticate_merchant_api_key",
      { p_api_key: apiKey },
    );
    if (authError || !merchantId || !isUuid(merchantId)) return json({ error: "invalid_api_key" }, 401, origin);

    const url = new URL(req.url);
    const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
    const merchantIndex = parts.indexOf("merchants");
    const requestedMerchant = merchantIndex >= 0 ? parts[merchantIndex + 1] : "";
    if (merchantIndex < 0 || requestedMerchant !== String(merchantId)) {
      return json({ error: "merchant_scope_mismatch" }, 403, origin);
    }

    const action = parts[merchantIndex + 2] || "summary";
    if (action === "summary") {
      const { data, error } = await db.rpc("pay_merchant_summary", {
        p_merchant_account_id: merchantId,
      });
      if (error) return json({ error: "summary_unavailable" }, 503, origin);
      return json(data || {}, 200, origin);
    }

    if (action === "transactions") {
      let limit: number;
      try {
        limit = parseTransactionLimit(url.searchParams.get("limit"));
      } catch {
        return json({ error: "limit_must_be_between_1_and_100" }, 400, origin);
      }
      const { data, error } = await db.rpc("pay_merchant_transactions", {
        p_merchant_account_id: merchantId,
        p_limit: limit,
      });
      if (error) return json({ error: "transactions_unavailable" }, 503, origin);
      return json({ data: data || [] }, 200, origin);
    }

    return json({ error: "not_found" }, 404, origin);
  } catch {
    return json({ error: "request_failed" }, 400, origin);
  }
});
