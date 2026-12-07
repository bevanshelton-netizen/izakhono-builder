import { ApiError } from "./http-errors.mjs";

export function createOwnerResolver({ base, secret, db, fetchImpl = fetch, digestImpl = globalThis.crypto?.subtle }) {
  if (!base || !secret || typeof db !== "function" || !digestImpl) {
    throw new TypeError("Owner resolver requires Supabase URL, server credential, database adapter and WebCrypto.");
  }

  async function sha(value) {
    const bytes = await digestImpl.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  }

  async function verifiedIdentity(accessToken) {
    const token = String(accessToken || "").trim();
    if (!/^[A-Za-z0-9._~-]{80,8192}$/.test(token) || token.split(".").length !== 3) {
      throw new ApiError("owner_authentication_required");
    }
    let response;
    try {
      response = await fetchImpl(base.replace(/\/+$/, "") + "/auth/v1/user", {
        method: "GET",
        headers: {
          apikey: secret,
          authorization: "Bearer " + token,
          accept: "application/json"
        },
        cache: "no-store"
      });
    } catch {
      throw new ApiError("backend_unavailable");
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new ApiError("owner_authentication_required");
      throw new ApiError("backend_unavailable");
    }
    const identity = await response.json().catch(() => null);
    const userId = typeof identity?.id === "string" ? identity.id : "";
    const email = typeof identity?.email === "string" ? identity.email.trim().toLowerCase() : "";
    if (!userId || !email || !identity.email_confirmed_at) {
      throw new ApiError("owner_email_verification_required");
    }
    return { id: userId, email };
  }

  async function resolve(accessToken, legacyOwnerToken = "") {
    const user = await verifiedIdentity(accessToken);
    const linkPath = "iz_core_vf_one_links?select=one_account_id&user_id=eq." +
      encodeURIComponent(user.id) + "&limit=1";
    let links = await db(linkPath);
    let accountId = links?.[0]?.one_account_id || null;

    if (!accountId) {
      const proof = String(legacyOwnerToken || "").trim();
      if (!proof || proof.length > 512) {
        throw new ApiError("owner_account_link_requires_existing_owner_credential");
      }
      const proofHash = await sha(proof);
      const matches = await db(
        "vf_one_accounts?select=*&access_token_hash=eq." +
        encodeURIComponent(proofHash) + "&status=eq.active&limit=1"
      );
      const candidate = Array.isArray(matches) ? matches[0] : null;
      if (!candidate || String(candidate.owner_email || "").trim().toLowerCase() !== user.email) {
        throw new ApiError("owner_credential_email_mismatch");
      }
      const replacementToken = [...crypto.getRandomValues(new Uint8Array(32))]
        .map(byte => byte.toString(16).padStart(2, "0")).join("");
      const replacementHash = await sha(replacementToken);
      let recovery;
      try {
        recovery = await db("rpc/iz_one_owner_recover", "POST", {
          p_user_id: user.id,
          p_one_account_id: candidate.id,
          p_email: user.email,
          p_expected_hash: proofHash,
          p_new_hash: replacementHash
        });
      } catch {
        throw new ApiError("owner_account_recovery_failed");
      }
      if (recovery?.ok !== true || recovery?.one_account_id !== candidate.id) {
        throw new ApiError("owner_account_recovery_failed");
      }
      accountId = candidate.id;
    }

    const accounts = await db(
      "vf_one_accounts?select=*&id=eq." + encodeURIComponent(accountId) + "&limit=1"
    );
    const account = Array.isArray(accounts) ? accounts[0] : null;
    if (!account || account.status !== "active") {
      throw new ApiError("owner_account_inactive");
    }
    if (String(account.owner_email || "").trim().toLowerCase() !== user.email) {
      throw new ApiError("owner_account_identity_mismatch");
    }
    return { a: account, h: account.access_token_hash || null, user };
  }

  return Object.freeze({ resolve, verifiedIdentity });
}
