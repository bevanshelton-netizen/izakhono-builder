import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), { status: 405, headers });
  }
  return new Response(JSON.stringify({
    ok: false,
    error: "legacy_merchant_endpoint_retired",
    replacement: "izakhono-pay-merchant-api",
    money_movement: false,
  }), { status: 410, headers });
});
