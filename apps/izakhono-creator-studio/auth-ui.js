(() => {
  const config = window.CREATOR_STUDIO_AUTH_CONFIG || {};
  const root = String(config.url || "").replace(/\/+$/, "");
  const key = String(config.publishableKey || "");
  const sessionKey = "izakhono-creator-studio:owner-session:v1";
  const $ = id => document.getElementById(id);
  let requestedEmail = "";
  let busy = false;

  function showMessage(text, state = "neutral") {
    const node = $("owner-auth-message");
    if (!node) return;
    node.textContent = text;
    node.dataset.state = state;
  }
  function readSession() {
    try {
      const value = JSON.parse(sessionStorage.getItem(sessionKey) || "null");
      return value && typeof value.access_token === "string" && typeof value.refresh_token === "string" ? value : null;
    } catch { return null; }
  }
  function saveSession(session) {
    const seconds = Math.max(60, Number(session.expires_in) || 3600);
    sessionStorage.setItem(sessionKey, JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: Date.now() + seconds * 1000
    }));
  }
  function clearSession() { sessionStorage.removeItem(sessionKey); }
  function lockWorkspace(message = "Sign in with an existing, verified IZAKHONO owner account to continue.") {
    clearSession();
    $("creator-app").hidden = true;
    $("owner-auth").hidden = false;
    $("owner-claim-form").hidden = true;
    $("owner-verify-form").hidden = true;
    $("owner-code").value = "";
    $("owner-claim-token").value = "";
    showMessage(message);
  }
  async function authRequest(path, body, accessToken = "") {
    if (!root || !key) throw new Error("auth_config_missing");
    const headers = { apikey: key, "content-type": "application/json", accept: "application/json" };
    if (accessToken) headers.authorization = "Bearer " + accessToken;
    const response = await fetch(root + path, {
      method: "POST",
      headers,
      body: JSON.stringify(body || {}),
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("supabase_auth_failed");
    return data;
  }
  async function validateOwner(session, claimToken = "") {
    const response = await fetch("/api/session", {
      method: "POST",
      headers: {
        authorization: "Bearer " + session.access_token,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify(claimToken ? { claim_token: claimToken } : {}),
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true || !data.owner) {
      const code = data.error || "owner_session_unavailable";
      if (code === "owner_account_link_required") {
        $("owner-claim-form").hidden = false;
        $("owner-claim-token").focus();
        showMessage("Your email is verified. To link this existing account safely, enter its original IZAKHONO ONE owner access token. Email matching alone is not accepted.", "error");
        return false;
      }
      if (response.status === 401) {
        lockWorkspace("Your owner session is no longer valid. Please sign in again.");
        return false;
      }
      if (response.status === 403) {
        lockWorkspace("This verified email is not authorised for the linked active owner account.");
        return false;
      }
      showMessage("The owner identity service could not verify access. Workspace access remains locked.", "error");
      return false;
    }
    $("owner-auth").hidden = true;
    $("creator-app").hidden = false;
    $("owner-session-label").textContent = "OWNER VERIFIED · " + data.owner.email;
    showMessage("Owner identity verified. Campaign drafting is available; publishing and external actions are not connected.", "success");
    return true;
  }
  async function refreshSession(session) {
    if (Number(session.expires_at) > Date.now() + 60000) return session;
    const next = await authRequest("/auth/v1/token?grant_type=refresh_token", { refresh_token: session.refresh_token });
    if (!next.access_token || !next.refresh_token) throw new Error("session_refresh_failed");
    saveSession(next);
    return readSession();
  }
  async function requestCode(event) {
    event.preventDefault();
    if (busy) return;
    const email = String($("owner-email").value || "").trim().toLowerCase();
    if (!email) return;
    busy = true;
    $("owner-request-code").disabled = true;
    showMessage("Requesting a sign-in code…");
    try {
      await authRequest("/auth/v1/otp", { email, create_user: false });
      requestedEmail = email;
      $("owner-verify-form").hidden = false;
      $("owner-code").focus();
      showMessage("If this is a registered, confirmed owner address, a one-time code has been sent. New accounts are not created here.", "success");
    } catch {
      showMessage("A sign-in code could not be requested. Check the registered owner email and try again.", "error");
    } finally {
      busy = false;
      $("owner-request-code").disabled = false;
    }
  }
  async function verifyCode(event) {
    event.preventDefault();
    if (busy) return;
    const email = requestedEmail || String($("owner-email").value || "").trim().toLowerCase();
    const token = String($("owner-code").value || "").trim();
    if (!email || !/^\d{6}$/.test(token)) {
      showMessage("Enter the six-digit code sent to the registered owner email.", "error");
      return;
    }
    busy = true;
    $("owner-verify-code").disabled = true;
    showMessage("Verifying your email…");
    try {
      const session = await authRequest("/auth/v1/verify", { email, token, type: "email" });
      if (!session.access_token || !session.refresh_token) throw new Error("session_missing");
      saveSession(session);
      try {
        await validateOwner(session);
      } catch {
        showMessage("Your email was verified, but the owner service could not be reached. Workspace access remains locked; retry after connectivity is restored.", "error");
      }
    } catch {
      showMessage("The code could not be verified. Request a new code and try again.", "error");
    } finally {
      busy = false;
      $("owner-verify-code").disabled = false;
    }
  }
  async function claimExistingAccount(event) {
    event.preventDefault();
    const session = readSession();
    const claimToken = String($("owner-claim-token").value || "").trim();
    if (!session || !claimToken) return;
    $("owner-claim-submit").disabled = true;
    showMessage("Verifying the existing owner credential and completing the protected account link…");
    try {
      const ok = await validateOwner(session, claimToken);
      if (ok) $("owner-claim-form").hidden = true;
    } catch {
      showMessage("The protected owner-link service could not be reached. The credential was not confirmed; try again when connectivity is restored.", "error");
    } finally {
      $("owner-claim-token").value = "";
      $("owner-claim-submit").disabled = false;
    }
  }
  async function signOut() {
    const session = readSession();
    if (session) {
      try { await authRequest("/auth/v1/logout", {}, session.access_token); } catch { /* local session is still cleared */ }
    }
    lockWorkspace("You have signed out.");
  }

  $("owner-request-form").addEventListener("submit", requestCode);
  $("owner-verify-form").addEventListener("submit", verifyCode);
  $("owner-claim-form").addEventListener("submit", claimExistingAccount);
  $("owner-sign-out").addEventListener("click", signOut);
  window.addEventListener("creator-auth-expired", () => lockWorkspace("Your owner session expired. Sign in again to continue."));

  (async function restoreSession() {
    const session = readSession();
    if (!session) return;
    try {
      const refreshed = await refreshSession(session);
      await validateOwner(refreshed);
    } catch {
      lockWorkspace("Your owner session could not be restored. Please sign in again.");
    }
  })();

  window.CREATOR_STUDIO_OWNER_SESSION = Object.freeze({
    getAccessToken: async () => {
      const session = readSession();
      if (!session) return "";
      try {
        return (await refreshSession(session)).access_token;
      } catch {
        lockWorkspace("Your owner session expired. Sign in again to continue.");
        return "";
      }
    }
  });
})();
