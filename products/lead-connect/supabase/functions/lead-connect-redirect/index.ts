Deno.serve(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { "Allow": "GET, HEAD", "Cache-Control": "no-store" },
    });
  }
  const requestUrl = new URL(req.url);
  const code = requestUrl.searchParams.get("code") ?? "";
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(code)) {
    return new Response("QR code not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return new Response("QR service unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  let referrerHost: string | null = null;
  const referer = req.headers.get("referer");
  if (referer) {
    try { referrerHost = new URL(referer).hostname.slice(0, 253); } catch { referrerHost = null; }
  }
  const ua = (req.headers.get("user-agent") ?? "").toLowerCase();
  const deviceCategory = /ipad|tablet/.test(ua) ? "tablet"
    : /mobile|android|iphone|ipod/.test(ua) ? "mobile"
    : ua.length > 0 ? "desktop" : "other";
  try {
    const rpc = await fetch(`${supabaseUrl}/rest/v1/rpc/lead_connect_resolve_and_log_qr`, {
      method: "POST",
      headers: {
        "apikey": serviceKey,
        "Authorization": `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_code: code,
        p_referrer_host: referrerHost,
        p_device_category: deviceCategory,
      }),
    });
    if (!rpc.ok) {
      return new Response("QR service unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const result = await rpc.json();
    if (!result?.ok || !result.destination_url) {
      return new Response("QR code not found or inactive", { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    return new Response(null, {
      status: 302,
      headers: {
        "Location": result.destination_url,
        "Cache-Control": "no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("QR service unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
});
