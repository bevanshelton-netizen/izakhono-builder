const config = window.IZAKHONO_SUPABASE_CONFIG || {};
const root = String(config.url || "").replace(/\/+$/, "");
const key = String(config.publishableKey || "");
const sessionKey = "izakhono-one:owner-session:v1";
const $ = (selector) => document.querySelector(selector);

let requestedEmail = "";
let busy = false;

function message(text, state = "neutral") {
  const element = $("#owner-auth-message");
  element.textContent = text;
  element.dataset.state = state;
}
function readSession() {
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) || "null");
    return value && typeof value.access_token === "string" &&
      typeof value.refresh_token === "string" ? value : null;
  } catch {
    return null;
  }
}
function saveSession(session) {
  const expiresIn = Math.max(60, Number(session.expires_in) || 3600);
  sessionStorage.setItem(sessionKey, JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: Date.now() + expiresIn * 1000
  }));
}
function clearSession() {
  sessionStorage.removeItem(sessionKey);
  $("#owner-content").hidden = true;
  $("#owner-auth").hidden = false;
  $("#refresh-command").hidden = true;
  $("#owner-sign-out").hidden = true;
  $("#owner-email-label").hidden = true;
  $("#owner-retry").hidden = true;
  $("#owner-claim-form").hidden = true;
}
async function authRequest(path, body, accessToken = "") {
  if (!root || !key) throw new Error("Supabase owner sign-in is not configured.");
  const headers = { apikey: key, "content-type": "application/json", accept: "application/json" };
  if (accessToken) headers.authorization = "Bearer " + accessToken;
  const response = await fetch(root + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body || {}),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || "Authentication request failed.");
  return data;
}
async function requestCode(event) {
  event.preventDefault();
  if (busy) return;
  const email = String($("#owner-email").value || "").trim().toLowerCase();
  if (!email) return;
  busy = true;
  $("#otp-request-form").querySelector("button").disabled = true;
  message("Requesting a sign-in code…");
  try {
    await authRequest("/auth/v1/otp", { email, create_user: false });
    requestedEmail = email;
    $("#owner-email").value = email;
    $("#otp-verify-form").hidden = false;
    $("#owner-code").focus();
    message("If this is a registered, confirmed owner address, a one-time code has been sent. New accounts are not created here.", "success");
  } catch (error) {
    message(String(error.message || error), "error");
  } finally {
    busy = false;
    $("#otp-request-form").querySelector("button").disabled = false;
  }
}
async function verifyCode(event) {
  event.preventDefault();
  if (busy) return;
  const email = requestedEmail || String($("#owner-email").value || "").trim().toLowerCase();
  const code = String($("#owner-code").value || "").trim();
  if (!email || !/^\d{6}$/.test(code)) {
    message("Enter the six-digit code sent to the owner email address.", "error");
    return;
  }
  busy = true;
  $("#otp-verify-form").querySelector("button").disabled = true;
  message("Verifying your email…");
  try {
    const session = await authRequest("/auth/v1/verify", { email, token: code, type: "email" });
    if (!session.access_token || !session.refresh_token) throw new Error("Supabase did not return a valid owner session.");
    saveSession(session);
    await openOwnerWorkspace();
  } catch (error) {
    message(String(error.message || error), "error");
  } finally {
    busy = false;
    $("#otp-verify-form").querySelector("button").disabled = false;
  }
}
async function refreshSession(session) {
  if (Number(session.expires_at) > Date.now() + 60000) return session;
  const next = await authRequest("/auth/v1/token?grant_type=refresh_token", { refresh_token: session.refresh_token });
  if (!next.access_token || !next.refresh_token) throw new Error("Owner session refresh failed.");
  saveSession(next);
  return readSession();
}
async function openOwnerWorkspace(claimToken = "") {
  let session = readSession();
  if (!session) throw new Error("Sign in again to continue.");
  session = await refreshSession(session);
  let response;
  try {
    response = await fetch(root + "/functions/v1/izakhono-one-api", {
      method: "POST",
      headers: {
        apikey: key,
        authorization: "Bearer " + session.access_token,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify({ action: "owner_session", claim_token: claimToken || undefined }),
      cache: "no-store"
    });
  } catch {
    message("Your email is verified, but the owner-link service could not be reached. Workspace access remains locked.", "error");
    $("#owner-retry").hidden = false;
    return;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok || !data.owner) {
    const reason = data.error || data.message || "owner_session_unavailable";
    if (reason === "owner_account_link_requires_existing_owner_credential") {
      $("#owner-claim-form").hidden = false;
      $("#owner-claim-token").focus();
      message("Your email is verified. To link this existing account safely, enter its original ONE owner access token. Email matching alone is not accepted.", "error");
    } else {
      message("Email verification succeeded, but the secure IZAKHONO owner-session API is not yet available (" + reason + "). Workspace access remains locked until the reviewed API update is released.", "error");
      $("#owner-retry").hidden = false;
    }
    return;
  }
  $("#owner-auth").hidden = true;
  $("#owner-content").hidden = false;
  $("#refresh-command").hidden = false;
  $("#owner-sign-out").hidden = false;
  $("#owner-email-label").hidden = false;
  $("#owner-email-label").textContent = data.owner.email;
  $("#owner-retry").hidden = true;
  $("#owner-claim-form").hidden = true;
  $("#owner-claim-token").value = "";
  const lock = $("#owner-lock");
  const ownerEntitled = data.owner.entitlements?.status === "active" && data.owner.entitlements?.entitlement_key === "platform_owner" && data.owner.entitlements?.unlimited_access === true;
  lock.querySelector("strong").textContent = ownerEntitled ? "Owner access verified · Unlimited" : "Owner identity verified";
  lock.querySelector("small").textContent = ownerEntitled
    ? "Full IZAKHONO ONE owner entitlement active. No product-imposed feature or usage quotas; actual infrastructure capacity and security approvals still apply."
    : "Signed in as " + data.owner.email + " · " + data.owner.business_name + ". Operational controls remain separately gated by FORTRESS and verified runtime evidence.";
  message("Secure owner session verified. The overview is available; production controls remain locked.", "success");
  window.dispatchEvent(new Event("one-owner-authenticated"));
}
async function signOut() {
  const session = readSession();
  if (session) {
    try { await authRequest("/auth/v1/logout", {}, session.access_token); } catch { /* local session is cleared regardless */ }
  }
  clearSession();
  $("#owner-code").value = "";
  $("#owner-auth").hidden = false;
  message("You have signed out of IZAKHONO ONE.");
}
$("#otp-request-form").addEventListener("submit", requestCode);
$("#otp-verify-form").addEventListener("submit", verifyCode);
$("#owner-sign-out").addEventListener("click", signOut);
$("#owner-retry").addEventListener("click", () => openOwnerWorkspace().catch(error => message(String(error.message || error), "error")));
$("#owner-claim-form").addEventListener("submit", async event => {
  event.preventDefault();
  const token = String($("#owner-claim-token").value || "").trim();
  if (!token) {
    message("Enter the existing ONE owner access token to complete the first account link.", "error");
    return;
  }
  const button = $("#owner-claim-form").querySelector("button");
  button.disabled = true;
  message("Verifying the existing account credential…");
  try {
    await openOwnerWorkspace(token);
  } catch (error) {
    message(String(error.message || error), "error");
  } finally {
    $("#owner-claim-token").value = "";
    button.disabled = false;
  }
});
(async function restoreOwnerSession() {
  const session = readSession();
  if (!session) return;
  message("Restoring your secure owner session…");
  try {
    await openOwnerWorkspace();
  } catch (error) {
    clearSession();
    message(String(error.message || error), "error");
  }
})();
