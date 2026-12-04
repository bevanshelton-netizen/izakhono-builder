import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), { status: 405, headers });
  }
  return new Response(JSON.stringify({
    ok: false,
    status: "provider_bridge_not_configured",
    error: "This legacy bridge does not execute or verify provider transactions. Use the configured provider-specific adapter and authoritative reconciliation path.",
    money_movement: false,
  }), { status: 503, headers });
});
