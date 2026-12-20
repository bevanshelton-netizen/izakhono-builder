import { NextResponse } from "next/server";

export async function requireVerifiedOwner(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const base = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!base || !key || !token) {
    return { response: NextResponse.json({ ok: false, error: "owner_authentication_required" }, { status: 401 }) };
  }
  try {
    const response = await fetch(base.replace(/\/+$/, "") + "/auth/v1/user", {
      headers: { apikey: key, authorization: "Bearer " + token, accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return { response: NextResponse.json({ ok: false, error: "owner_authentication_required" }, { status: 401 }) };
    const identity = await response.json();
    if (!identity?.id || !identity?.email || !identity?.email_confirmed_at) {
      return { response: NextResponse.json({ ok: false, error: "verified_owner_email_required" }, { status: 403 }) };
    }
    return { user: { id: String(identity.id), email: String(identity.email).trim().toLowerCase() } };
  } catch {
    return { response: NextResponse.json({ ok: false, error: "owner_identity_service_unavailable" }, { status: 503 }) };
  }
}
