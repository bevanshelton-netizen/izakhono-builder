const STORE_PATHS = { style: "style", home: "home", beauty: "beauty", tech: "tech", lifestyle: "lifestyle" };
const $ = (id) => document.getElementById(id);
const safeText = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const safeImage = (value) => {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
};
const slugFromLocation = (stores) => {
  const host = location.hostname.toLowerCase();
  const hostMatch = stores.find((store) => store.hostnames.some((hostname) => hostname.toLowerCase() === host));
  if (hostMatch) return hostMatch.id;
  const query = new URLSearchParams(location.search).get("store");
  if (query && STORE_PATHS[query]) return query;
  const path = location.pathname.split("/").filter(Boolean)[0];
  return STORE_PATHS[path] || "style";
};
async function loadJson(path) {
  const response = await fetch(path, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error("Unable to load store configuration");
  return response.json();
}
function renderStoreNav(stores, current) {
  $("store-nav").innerHTML = stores.map((store) =>
    '<a href="/?store=' + encodeURIComponent(store.id) + '"' +
    (store.id === current.id ? ' aria-current="page"' : "") + ">" + safeText(store.name.replace("IZAKHONO ", "")) + "</a>"
  ).join("");
  $("network-grid").innerHTML = stores.map((store) =>
    '<a class="network-card" href="/?store=' + encodeURIComponent(store.id) + '">' +
    "<small>IZAKHONO COLLECTION</small><strong>" + safeText(store.name) + "</strong><span>" + safeText(store.category) + " →</span></a>"
  ).join("");
}
function renderProducts(products) {
  if (!products.length) return;
  $("catalogue-state").hidden = true;
  $("product-grid").hidden = false;
  $("product-grid").innerHTML = products.map((product) =>
    '<article class="product-card"><img src="' + safeText(safeImage(product.image)) + '" alt="' + safeText(product.name) + '">' +
    "<div><h3>" + safeText(product.name) + "</h3><p>" + safeText(product.description) +
    '</p><strong>' + safeText(product.currency || "ZAR") + " " + safeText(Number(product.price).toFixed(2)) + "</strong></div></article>"
  ).join("");
}
async function init() {
  const [storeData, catalogData] = await Promise.all([
    loadJson("/data/stores.json"),
    loadJson("/data/catalog.json")
  ]);
  const stores = storeData.stores;
  const current = stores.find((store) => store.id === slugFromLocation(stores)) || stores[0];
  document.documentElement.style.setProperty("--brand", current.theme.primary);
  document.documentElement.style.setProperty("--accent", current.theme.accent);
  document.documentElement.style.setProperty("--surface", current.theme.surface);
  document.title = current.name + " | IZAKHONO";
  $("brand-name").textContent = current.name;
  $("brand-sub").textContent = "AN INDEPENDENT IZAKHONO SHOP";
  $("hero-eyebrow").textContent = current.category.toUpperCase();
  $("hero-title").innerHTML = safeText(current.name) + '<br><em>' + safeText(current.tagline) + "</em>";
  $("hero-description").textContent = current.description;
  $("hero-monogram").textContent = current.name.split(" ").at(-1).slice(0, 1) + ".";
  $("hero-caption").textContent = "INDEPENDENTLY CURATED · " + current.category.toUpperCase();
  $("catalogue-title").textContent = current.name + " collection";
  $("catalogue-description").textContent = "Only products from approved, sample-tested suppliers will be published.";
  renderStoreNav(stores, current);
  const products = catalogData.products.filter((p) => p.storeId === current.id && p.status === "active" && p.supplierStatus === "active" && Number.isFinite(Number(p.price)) && p.price > 0);
  renderProducts(products);
  $("year").textContent = new Date().getFullYear();
  $("menu-toggle").addEventListener("click", () => $("store-nav").classList.toggle("open"));
  if (current.checkoutEnabled !== true) {
    $("browse-link").textContent = "Collection coming soon";
    $("browse-link").setAttribute("aria-disabled", "true");
    $("browse-link").addEventListener("click", (event) => event.preventDefault());
  }
}
init().catch((error) => {
  $("catalogue-state").innerHTML = "<h3>Store temporarily unavailable</h3><p>" + safeText(error.message) + "</p>";
});
