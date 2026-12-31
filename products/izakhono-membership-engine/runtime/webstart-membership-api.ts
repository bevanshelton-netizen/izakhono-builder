// IZAKHONO Membership & Directory API adapter for the existing WebStart renderer.
// The service-role key never leaves this server-side module. All mutations are transactional RPC calls.
const MEMBERSHIP_ALLOWED_ORIGINS = new Set([
  "https://yfawrenhudjomhnglfhq.supabase.co",
  "https://edubuildshelton.org.za",
  "https://www.edubuildshelton.org.za"
]);
const MEMBERSHIP_ACTIONS = new Set([
  "member.claim","member.portal","listing.create_own","content.list","content.create","content.publish","events.list","events.create","events.publish","tenant.claim","tenant.summary","members.list","member.enroll","member.approve",
  "listings.list","listing.create","listing.moderate","plan.create","plan.publish","subscription.create"
]);

function membershipResponse(body: unknown, status = 200, origin = ""): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "vary": "Origin"
  });
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
    headers.set("access-control-allow-headers", "authorization, apikey, content-type");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function handleMembershipApi(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin") || "";
  if (origin && !MEMBERSHIP_ALLOWED_ORIGINS.has(origin)) {
    return membershipResponse({ error: "ORIGIN_DENIED" }, 403);
  }
  if (req.method === "OPTIONS") return membershipResponse({ ok: true }, 200, origin);

  const service = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  if (req.method === "GET" && url.searchParams.get("action") === "public_listings") {
    const tenantId = url.searchParams.get("tenant_id") || "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
      return membershipResponse({ error: "INVALID_TENANT" }, 400, origin);
    }
    const { data: tenant, error: tenantError } = await service.from("membership_tenants")
      .select("id,status,settings").eq("id", tenantId).maybeSingle();
    if (tenantError || !tenant || tenant.status !== "active" || tenant.settings?.publicDirectoryEnabled === false) {
      return membershipResponse({ listings: [] }, 200, origin);
    }
    const { data: rows, error } = await service.from("membership_listings")
      .select("id,owner_member_id,name,slug,summary,description,category,location,contact,attributes")
      .eq("tenant_id", tenantId).eq("visibility", "public").eq("moderation_status", "approved")
      .order("created_at", { ascending: false }).limit(50);
    if (error) return membershipResponse({ error: "DIRECTORY_UNAVAILABLE" }, 503, origin);
    const candidates = rows || [];
    const allowedCategories = tenant.settings?.publicListingMemberCategories;
    let allowedMembers = new Map<string, any>();
    if (Array.isArray(allowedCategories)) {
      const ownerIds = [...new Set(candidates.map((row: any) => row.owner_member_id).filter(Boolean))];
      if (ownerIds.length) {
        const { data: members } = await service.from("membership_members")
          .select("id,status,profile").eq("tenant_id", tenantId).eq("status", "active").in("id", ownerIds);
        allowedMembers = new Map((members || []).map((member: any) => [member.id, member]));
      }
    }
    const listings = candidates.filter((row: any) => {
      if (tenant.settings?.workplacePartnerDirectoryRequiresConsent === true && row.attributes?.directoryConsent !== true) return false;
      if (Array.isArray(allowedCategories)) {
        const member = allowedMembers.get(row.owner_member_id);
        if (!member || !allowedCategories.includes(member.profile?.memberCategory)) return false;
        if (tenant.settings?.publicStudentDirectory === false && member.profile?.memberCategory === "student") return false;
      }
      return true;
    }).map((row: any) => ({
      id: row.id, name: row.name, slug: row.slug, summary: row.summary,
      description: row.description, category: row.category, location: row.location, contact: row.contact
    }));
    return membershipResponse({ listings }, 200, origin);
  }

  if (req.method === "GET" && (url.searchParams.get("action") === "public_content" || url.searchParams.get("action") === "public_events")) {
    const tenantId = url.searchParams.get("tenant_id") || "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
      return membershipResponse({ error: "INVALID_TENANT" }, 400, origin);
    }
    const isContent = url.searchParams.get("action") === "public_content";
    const { data, error } = await service.rpc(isContent ? "membership_public_content" : "membership_public_events", { p_tenant_id: tenantId });
    if (error) return membershipResponse({ error: isContent ? "CONTENT_UNAVAILABLE" : "EVENTS_UNAVAILABLE" }, 503, origin);
    return membershipResponse({ items: data || [] }, 200, origin);
  }

  if (req.method !== "POST") return membershipResponse({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return membershipResponse({ error: "JSON_REQUIRED" }, 415, origin);
  }
  const raw = await req.text();
  if (raw.length > 32768) return membershipResponse({ error: "PAYLOAD_TOO_LARGE" }, 413, origin);
  let body: any;
  try { body = JSON.parse(raw); } catch { return membershipResponse({ error: "INVALID_JSON" }, 400, origin); }

  const tenantId = String(body.tenant_id || "");
  const action = String(body.action || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId) || !MEMBERSHIP_ACTIONS.has(action)) {
    return membershipResponse({ error: "INVALID_REQUEST" }, 400, origin);
  }
  const authorization = req.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return membershipResponse({ error: "AUTHENTICATION_REQUIRED" }, 401, origin);
  const authClient = createClient(SUPABASE_URL, PUBLIC_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } }
  });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user || !user.email_confirmed_at) {
    return membershipResponse({ error: "VERIFIED_ACCOUNT_REQUIRED" }, 401, origin);
  }
  if (action === "content.list" || action === "events.list") {
    const rpc = action === "content.list" ? "membership_admin_list_content" : "membership_admin_list_events";
    const { data, error } = await service.rpc(rpc, { p_tenant_id: tenantId, p_actor_user_id: user.id });
    if (error) {
      const message = String(error.message || "");
      const status = message.includes("DENIED") ? 403 : 500;
      return membershipResponse({ error: status === 500 ? "ADMIN_LIST_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: data || [] }, 200, origin);
  }

  if (action === "content.create" || action === "events.create") {
    const rpc = action === "content.create" ? "membership_admin_create_content" : "membership_admin_create_event";
    const { data, error } = await service.rpc(rpc, {
      p_tenant_id: tenantId,
      p_actor_user_id: user.id,
      p_payload: body.payload && typeof body.payload === "object" ? body.payload : {}
    });
    if (error) {
      const message = String(error.message || "");
      const status = message.includes("DENIED") ? 403 : message.includes("INVALID") ? 400 : message.includes("NOT_FOUND") ? 404 : 500;
      return membershipResponse({ error: status === 500 ? "CONTENT_EVENT_CREATE_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: data }, 200, origin);
  }

  if (action === "content.publish" || action === "events.publish") {
    const isContent = action === "content.publish";
    const rpc = isContent ? "membership_admin_publish_content" : "membership_admin_publish_event";
    const { data, error } = await service.rpc(rpc, {
      p_tenant_id: tenantId,
      p_actor_user_id: user.id,
      [isContent ? "p_content_id" : "p_event_id"]: body.payload?.id
    });
    if (error) {
      const message = String(error.message || "");
      const status = message.includes("DENIED") ? 403 : message.includes("INVALID") ? 400 : message.includes("NOT_FOUND") ? 404 : 500;
      return membershipResponse({ error: status === 500 ? "CONTENT_EVENT_PUBLISH_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: data }, 200, origin);
  }

  if (action === "member.claim") {
    const { data: claimData, error: claimError } = await service.rpc("membership_claim_member", {
      p_tenant_id: tenantId,
      p_actor_user_id: user.id
    });
    if (claimError) {
      const message = String(claimError.message || "");
      const status = message.includes("DENIED") ? 403 : message.includes("NOT_FOUND") ? 404 : 500;
      return membershipResponse({ error: status === 500 ? "MEMBER_CLAIM_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: claimData }, 200, origin);
  }

  if (action === "member.portal") {
    const { data: portalData, error: portalError } = await service.rpc("membership_member_portal", {
      p_tenant_id: tenantId,
      p_actor_user_id: user.id
    });
    if (portalError) {
      const message = String(portalError.message || "");
      const status = message.includes("DENIED") ? 403 : message.includes("NOT_FOUND") ? 404 : 500;
      return membershipResponse({ error: status === 500 ? "MEMBER_PORTAL_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: portalData }, 200, origin);
  }

  if (action === "listing.create_own") {
    const { data: listingData, error: listingError } = await service.rpc("membership_create_own_listing", {
      p_tenant_id: tenantId,
      p_actor_user_id: user.id,
      p_payload: body.payload && typeof body.payload === "object" ? body.payload : {}
    });
    if (listingError) {
      const message = String(listingError.message || "");
      const status = message.includes("DENIED") ? 403 : message.includes("NOT_FOUND") ? 404 : message.includes("INVALID") ? 400 : 500;
      return membershipResponse({ error: status === 500 ? "PARTNER_LISTING_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: listingData }, 200, origin);
  }

  if (action === "plan.publish") {
    const { data: planData, error: planError } = await service.rpc("membership_publish_plan", {
      p_tenant_id: tenantId,
      p_actor_user_id: user.id,
      p_plan_id: body.payload?.plan_id
    });
    if (planError) {
      const message = String(planError.message || "");
      const status = message.includes("DENIED") ? 403 : message.includes("NOT_FOUND") ? 404 : message.includes("INVALID") ? 400 : 500;
      return membershipResponse({ error: status === 500 ? "PLAN_PUBLICATION_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: planData }, 200, origin);
  }

  if (action === "tenant.claim") {
    const { data: claimData, error: claimError } = await service.rpc("membership_claim_tenant", {
      p_tenant_id: tenantId,
      p_actor_user_id: user.id
    });
    if (claimError) {
      const message = String(claimError.message || "");
      const status = message.includes("DENIED") ? 403 : message.includes("NOT_FOUND") ? 404 : 500;
      return membershipResponse({ error: status === 500 ? "TENANT_CLAIM_FAILED" : message }, status, origin);
    }
    return membershipResponse({ ok: true, result: claimData }, 200, origin);
  }

  const { data, error } = await service.rpc("membership_execute", {
    p_action: action,
    p_tenant_id: tenantId,
    p_actor_user_id: user.id,
    p_payload: body.payload && typeof body.payload === "object" ? body.payload : {}
  });
  if (error) {
    const message = String(error.message || "");
    const status = message.includes("DENIED") ? 403 : message.includes("NOT_FOUND") ? 404 : message.includes("INVALID") ? 400 : 500;
    return membershipResponse({ error: status === 500 ? "MEMBERSHIP_OPERATION_FAILED" : message }, status, origin);
  }
  return membershipResponse({ ok: true, result: data }, 200, origin);
}
