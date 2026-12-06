export function createOwnerResolver({ base, secret, db, fetchImpl = fetch }) {
  if (!base || !secret || typeof db !== "function") {
    throw new TypeError("Owner resolver requires a Supabase URL, server credential and database adapter.");
  }

  async function resolve(accessToken) {
    const token = String(accessToken || "").trim();
    if (!/^[A-Za-z0-9._~-]{80,8192}$/.test(token) || token.split(".").length !== 3) {
      throw new Error("owner_authentication_required");
    }

    const response = await fetchImpl(base.replace(/\/+$/, "") + "/auth/v1/user", {
      method: "GET",
      headers: {
        apikey: secret,
        authorization: "Bearer " + token,
        accept: "application/json"
      },
      cache: "no-store"
    });
    if (!response.ok) throw new Error("owner_authentication_required");

    const identity = await response.json().catch(() => null);
    const userId = typeof identity?.id === "string" ? identity.id : "";
    const email = typeof identity?.email === "string" ? identity.email.trim().toLowerCase() : "";
    if (!userId || !email || !identity.email_confirmed_at) {
      throw new Error("owner_email_verification_required");
    }

    const linkPath = "iz_core_vf_one_links?select=one_account_id&user_id=eq." +
      encodeURIComponent(userId) + "&limit=1";
    let links = await db(linkPath);
    let accountId = links?.[0]?.one_account_id || null;

    if (!accountId) {
      const matches = await db(
        "vf_one_accounts?select=id,business_name,owner_email,status,plan&owner_email=eq." +
        encodeURIComponent(email) + "&status=eq.active&limit=2"
      );
      if (!Array.isArray(matches) || matches.length !== 1 || !matches[0]?.id) {
        throw new Error("owner_account_link_not_found_or_ambiguous");
      }
      accountId = matches[0].id;

      try {
        await db("iz_core_vf_one_links", "POST", {
          user_id: userId,
          one_account_id: accountId
        });
      } catch {
        links = await db(linkPath);
        if (links?.[0]?.one_account_id !== accountId) {
          throw new Error("owner_account_link_failed");
        }
      }
    }

    const accounts = await db(
      "vf_one_accounts?select=*&id=eq." + encodeURIComponent(accountId) + "&limit=1"
    );
    const account = Array.isArray(accounts) ? accounts[0] : null;
    if (!account || account.status !== "active") {
      throw new Error("owner_account_inactive");
    }

    return {
      a: account,
      h: null,
      user: { id: userId, email }
    };
  }

  return Object.freeze({ resolve });
}
