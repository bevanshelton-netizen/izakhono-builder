const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function fail(message: string, status: number) {
  return json({ ok: false, error: message }, status);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "GET") return fail("Method not allowed", 405);

  const authorization = req.headers.get("authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return fail("Sign-in required", 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return fail("Dashboard service unavailable", 503);

  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${tokenMatch[1]}` },
  });
  if (!userResponse.ok) return fail("Invalid or expired session", 401);
  const user = await userResponse.json();
  if (!user?.id) return fail("Invalid session", 401);

  const url = new URL(req.url);
  const slug = url.searchParams.get("customer") ?? "";
  if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug)) return fail("A valid customer slug is required", 400);

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Accept-Profile": "lead_connect",
    "Content-Profile": "lead_connect",
  };

  async function rest(path: string) {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, { headers });
    if (!response.ok) throw new Error("Database request failed");
    return await response.json();
  }

  try {
    const customers = await rest(`customers?select=id,slug,display_name,customer_status,plan_code,website_url,application_url,brand_config&id=not.is.null&slug=eq.${encodeURIComponent(slug)}&limit=1`);
    const customer = customers?.[0];
    if (!customer) return fail("Customer not found", 404);

    const memberships = await rest(`customer_memberships?select=role,status&customer_id=eq.${customer.id}&user_id=eq.${user.id}&status=eq.active&limit=1`);
    const membership = memberships?.[0];
    if (!membership) return fail("You do not have access to this customer workspace", 403);

    if (customer.customer_status === "suspended" || customer.customer_status === "closed") {
      return fail("This customer workspace is not currently available", 403);
    }

    const rawBrand = customer.brand_config ?? {};
    const publicBrand = {
      logoUrl: typeof rawBrand.logoUrl === "string" ? rawBrand.logoUrl : null,
      primaryColor: typeof rawBrand.primaryColor === "string" ? rawBrand.primaryColor : null,
      accentColor: typeof rawBrand.accentColor === "string" ? rawBrand.accentColor : null,
      displayName: typeof rawBrand.displayName === "string" ? rawBrand.displayName : null,
    };

    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [campaigns, locations, qrCodes, scans, leads] = await Promise.all([
      rest(`campaigns?select=id,slug,name,campaign_type,channel,status,location_id,created_at&customer_id=eq.${customer.id}&order=created_at.desc&limit=200`),
      rest(`locations?select=id,code,name,region,operational_status,verification_status&customer_id=eq.${customer.id}&order=name.asc&limit=500`),
      rest(`qr_codes?select=id,code,label,status,location_id,campaign_id,created_at&customer_id=eq.${customer.id}&order=created_at.desc&limit=500`),
      rest(`scan_events?select=id,campaign_id,qr_code_id,scanned_at,device_category,metadata&customer_id=eq.${customer.id}&scanned_at=gte.${encodeURIComponent(since)}&order=scanned_at.desc&limit=10000`),
      rest(`leads?select=id,lead_status,received_at,campaign_id,location_id&customer_id=eq.${customer.id}&received_at=gte.${encodeURIComponent(since)}&limit=10000`),
    ]);

    const realScans = (scans ?? []).filter((event: any) => event?.metadata?.test_event !== true && event?.metadata?.test_event !== "true");
    const byDay = new Map<string, number>();
    const byDevice = new Map<string, number>();
    const byCampaign = new Map<string, number>();
    for (const event of realScans) {
      const day = String(event.scanned_at).slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
      const device = event.device_category ?? "unknown";
      byDevice.set(device, (byDevice.get(device) ?? 0) + 1);
      if (event.campaign_id) byCampaign.set(event.campaign_id, (byCampaign.get(event.campaign_id) ?? 0) + 1);
    }
    const leadStatuses: Record<string, number> = {};
    for (const lead of leads ?? []) leadStatuses[lead.lead_status] = (leadStatuses[lead.lead_status] ?? 0) + 1;

    return json({
      ok: true,
      customer: {
        slug: customer.slug,
        name: customer.display_name,
        status: customer.customer_status,
        plan: customer.plan_code,
        websiteUrl: customer.website_url,
        applicationUrl: customer.application_url,
        brand: publicBrand,
      },
      access: { role: membership.role },
      period: { days: 30, since },
      metrics: {
        scans30d: realScans.length,
        leads30d: (leads ?? []).length,
        activeCampaigns: (campaigns ?? []).filter((item: any) => item.status === "active").length,
        activeQrCodes: (qrCodes ?? []).filter((item: any) => item.status === "active").length,
      },
      scanTrend: Array.from(byDay, ([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
      scansByDevice: Array.from(byDevice, ([device, count]) => ({ device, count })),
      scansByCampaign: Array.from(byCampaign, ([campaignId, count]) => ({
        campaignId,
        campaignName: campaigns.find((item: any) => item.id === campaignId)?.name ?? "Campaign",
        count,
      })),
      leadStatuses,
      campaigns,
      locations,
      qrCodes,
      privacy: {
        studentApplicationDataIsNotStoredHere: true,
        rawIpAddressesAndPreciseLocationAreNotCollected: true,
        testScansAreExcludedFromMetrics: true,
      },
    });
  } catch {
    return fail("Unable to load customer workspace", 502);
  }
});