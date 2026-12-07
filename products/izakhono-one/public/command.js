const $ = (selector) => document.querySelector(selector);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
const pillarNames = {
  search: ["IZAKHONO SEARCH", "African-first discovery and search", "⌕"],
  connecta: ["CONNECTA", "Community, messaging and connections", "◉"],
  ai: ["ONE AI", "Personal and business intelligence", "✦"],
  cloud: ["ONE CLOUD", "Files and collaborative workspace", "☁"],
  commerce: ["ONE COMMERCE", "Storefronts, payments and commerce", "◇"],
  nav: ["IZAKHONO NAV", "Mobility, navigation and safety", "⌖"],
  fortress: ["FORTRESS", "Identity, policy and security controls", "◆"]
};

function setPill(element, label, state = "unknown") {
  element.textContent = label;
  element.className = "status-pill " + state;
}
function displayState(state) {
  if (state === "verified" || state === "executable" || state === "healthy") return "ready";
  if (state === "failed" || state === "unhealthy" || state === "offline") return "failed";
  return "pending";
}
async function getJson() {
  const config = window.IZAKHONO_SUPABASE_CONFIG || {};
  const sessionKey = "izakhono-one:owner-session:v1";
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem(sessionKey) || "null"); } catch {}
  if (!config.url || !config.publishableKey || !session?.access_token) {
    throw new Error("A verified owner session and Supabase configuration are required.");
  }
  let root = String(config.url || "");
  while (root.endsWith("/")) root = root.slice(0, -1);
  const response = await fetch(root + "/functions/v1/izakhono-one-api", {
    method: "POST",
    headers: {
      apikey: config.publishableKey,
      authorization: "Bearer " + session.access_token,
      "content-type": "application/json",
      accept: "application/json"
    },
    body: JSON.stringify({ action: "command_overview" }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || "Owner overview returned " + response.status);
  return data;
}
function renderPillars(runtimeRows, contractRows) {
  const grid = $("#pillar-grid");
  grid.replaceChildren();
  const runtime = new Map(runtimeRows.map((row) => [row.service_slug, row]));
  const contracts = new Map(contractRows.map((row) => [row.service_slug, row]));
  for (const [slug, [name, description, icon]] of Object.entries(pillarNames)) {
    const current = runtime.get(slug) || {};
    const contract = contracts.get(slug);
    const state = String(current.state || "unknown").toLowerCase();
    const health = String(current.health || "unknown").toLowerCase();
    const card = document.createElement("article");
    card.className = "pillar-card";
    const head = document.createElement("div");
    head.className = "pillar-card-head";
    const mark = document.createElement("span");
    mark.className = "pillar-icon";
    mark.textContent = icon;
    const title = document.createElement("h3");
    title.textContent = name;
    head.append(mark, title);
    const copy = document.createElement("p");
    copy.textContent = contract ? description : description + " · contract not returned";
    const meta = document.createElement("div");
    meta.className = "pillar-meta";
    const pill = document.createElement("span");
    setPill(pill, state.toUpperCase(), displayState(state));
    const healthText = document.createElement("span");
    healthText.className = "pillar-health";
    healthText.textContent = "Health: " + health;
    meta.append(pill, healthText);
    card.append(head, copy, meta);
    grid.append(card);
  }
}
async function refresh() {
  $("#refresh-command").disabled = true;
  $("#command-message").textContent = "Checking available endpoints…";
  try {
    const overview = await getJson();
    const { health, contracts, runtime, builder, flow, fortress } = overview;
    $("#core-status").textContent = health.status === "ok" ? "REACHABLE" : "UNHEALTHY";
    $("#core-detail").textContent = health.status === "ok" ? "ONE health endpoint responded" : "Health response needs review";
    $("#pillar-count").textContent = String(contracts.contracts?.length ?? 0);
    const executable = (runtime.runtime || []).filter((item) =>
      ["verified", "executable"].includes(String(item.state).toLowerCase()) &&
      String(item.health).toLowerCase() === "healthy"
    ).length;
    $("#executable-count").textContent = String(executable);
    $("#last-check").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    renderPillars(runtime.runtime || [], contracts.contracts || []);
    $("#builder-state").textContent = builder.internalHealthConfigured
      ? "Internal route is configured; upstream health still requires an independent check."
      : "Native Builder bridge exists; no internal health route is configured.";
    setPill($("#builder-badge"), builder.internalHealthConfigured ? "ROUTE CONFIGURED" : "FOUNDATION", builder.internalHealthConfigured ? "pending" : "unknown");
    $("#flow-state").textContent = flow.internalHealthConfigured
      ? "Internal route is configured; upstream health still requires an independent check."
      : "FLOW bridge exists; no internal health route is configured.";
    setPill($("#flow-badge"), flow.internalHealthConfigured ? "ROUTE CONFIGURED" : "FOUNDATION", flow.internalHealthConfigured ? "pending" : "unknown");
    const auditPersistent = fortress.audit?.persistent === true;
    $("#fortress-state").textContent = "Policy mode: " + String(fortress.mode || "unknown") + ". Persistent audit: " + (auditPersistent ? "enabled" : "not verified") + ".";
    setPill($("#fortress-badge"), auditPersistent ? "AUDIT PERSISTENT" : "PREPARE ONLY", auditPersistent ? "ready" : "pending");
    $("#command-message").textContent = executable + " of " + (runtime.runtime || []).length + " pillars meet the reported executable + healthy condition.";
  } catch (error) {
    $("#core-status").textContent = "UNAVAILABLE";
    $("#core-detail").textContent = "One or more status endpoints could not be read";
    $("#command-message").textContent = "Status refresh incomplete. " + String(error.message || error);
    $("#pillar-grid").replaceChildren();
    const message = document.createElement("p");
    message.className = "command-error";
    message.textContent = "The overview could not verify all platform endpoints. No service has been marked ready.";
    $("#pillar-grid").append(message);
  } finally {
    $("#refresh-command").disabled = false;
  }
}
$("#refresh-command").addEventListener("click", refresh);
window.refreshCommandCentre = refresh;
window.addEventListener("one-owner-authenticated", refresh);
