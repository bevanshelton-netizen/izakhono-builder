const DEFAULT_SUPABASE_URL = "https://yfawrenhudjomhnglfhq.supabase.co";
const DEFAULT_PUBLISHABLE_KEY = "sb_publishable_3KY--8Y_uuKEdfdumC2txg__OWTRo2p";

export function getSupabaseConfig(env = process.env) {
  const url = String(env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\\/+$/, "");
  const publishableKey = String(env.SUPABASE_PUBLISHABLE_KEY || DEFAULT_PUBLISHABLE_KEY).trim();
  return Object.freeze({ url, publishableKey });
}

const failure = (status, code) => ({ ok: false, status, code });

function classifyOwnerError(code) {
  switch (code) {
    case "owner_authentication_required":
    case "supabase_owner_session_required":
      return failure(401, "owner_authentication_required");
    case "owner_email_verification_required":
    case "owner_credential_email_mismatch":
    case "owner_account_identity_mismatch":
    case "owner_account_inactive":
      return failure(403, "owner_identity_not_authorized");
    case "owner_account_link_requires_existing_owner_credential":
      return failure(409, "owner_account_link_required");
    case "owner_account_recovery_failed":
      return failure(503, "owner_identity_service_unavailable");
    default:
      return failure(503, "owner_identity_service_unavailable");
  }
}

export async function verifyOwnerRequest({
  authorization = "",
  claimToken = "",
  fetchImpl = fetch,
  env = process.env
} = {}) {
  const match = /^Bearer ([A-Za-z0-9._~-]{80,8192})$/.exec(String(authorization || "").trim());
  if (!match || match[1].split(".").length !== 3) {
    return failure(401, "owner_authentication_required");
  }

  const claim = String(claimToken || "").trim();
  if (claim.length > 512) return failure(400, "invalid_owner_claim");

  const config = getSupabaseConfig(env);
  if (!config.url || !config.publishableKey) {
    return failure(503, "owner_identity_service_unavailable");
  }

  let response;
  let data;
  try {
    response = await fetchImpl(config.url + "/functions/v1/izakhono-one-api", {
      method: "POST",
      headers: {
        apikey: config.publishableKey,
        authorization: "Bearer " + match[1],
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify({
        action: "owner_session",
        ...(claim ? { claim_token: claim } : {})
      }),
      cache: "no-store"
    });
    data = await response.json().catch(() => null);
  } catch {
    return failure(503, "owner_identity_service_unavailable");
  }

  if (!response.ok || data?.ok !== true || !data?.owner) {
    const upstreamCode = String(data?.error || data?.code || "");
    return classifyOwnerError(upstreamCode);
  }

  const owner = data.owner;
  if (
    typeof owner.user_id !== "string" ||
    typeof owner.email !== "string" ||
    typeof owner.business_name !== "string" ||
    owner.status !== "active"
  ) {
    return failure(403, "owner_identity_not_authorized");
  }

  return {
    ok: true,
    owner: Object.freeze({
      user_id: owner.user_id,
      email: owner.email,
      business_name: owner.business_name,
      plan: typeof owner.plan === "string" ? owner.plan : "unknown",
      status: "active"
    })
  };
}

export function parseJsonBody(body, maxBytes = 16384) {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const size = Buffer.byteLength(JSON.stringify(body));
    return size <= maxBytes ? { ok: true, value: body } : { ok: false, status: 413, code: "payload_too_large" };
  }
  if (typeof body === "string") {
    if (Buffer.byteLength(body) > maxBytes) return { ok: false, status: 413, code: "payload_too_large" };
    try {
      const value = JSON.parse(body || "{}");
      return value && typeof value === "object" && !Array.isArray(value)
        ? { ok: true, value }
        : { ok: false, status: 400, code: "invalid_json" };
    } catch {
      return { ok: false, status: 400, code: "invalid_json" };
    }
  }
  if (body == null) return { ok: true, value: {} };
  return { ok: false, status: 400, code: "invalid_json" };
}
