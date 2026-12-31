const menuButton = document.querySelector("#menu-toggle");
const nav = document.querySelector("#main-nav");
const toast = document.querySelector("#toast");
let toastTimer;

menuButton?.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(open));
});

nav?.querySelectorAll("a").forEach(link => link.addEventListener("click", () => {
  nav.classList.remove("open");
  menuButton?.setAttribute("aria-expanded", "false");
}));

function showNotice(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 4200);
}

document.querySelector("#portal-button")?.addEventListener("click", () => {
  showNotice("Student sign-in is not connected in this private preview. No credentials have been requested or collected.");
});


const partnerSearch = document.querySelector("#partner-search");
const partnerListings = document.querySelector("#partner-listings");
const directoryStatus = document.querySelector("#directory-status");
let approvedPartners = [];

function renderPartnerDirectory() {
  if (!partnerListings) return;
  const query = (partnerSearch?.value || "").trim().toLowerCase();
  const matches = approvedPartners.filter(item => [item.name,item.summary,item.description,item.category,item.location?.city,item.location?.province,item.location?.display].filter(Boolean).join(" ").toLowerCase().includes(query));
  partnerListings.replaceChildren();
  if (!matches.length) {
    const empty = document.createElement("div");
    empty.className = "directory-empty";
    empty.textContent = approvedPartners.length ? "No approved partners match that search." : "The partner directory is not open yet. Approved and consenting workplace partners will appear here after institutional activation.";
    partnerListings.appendChild(empty);
    return;
  }
  for (const partner of matches) {
    const card = document.createElement("article");
    card.className = "directory-card";
    const heading = document.createElement("h3");
    heading.textContent = partner.name || "Approved workplace partner";
    const summary = document.createElement("p");
    summary.textContent = partner.summary || partner.description || "";
    const category = document.createElement("small");
    category.textContent = [partner.category, partner.location?.display || partner.location?.city || partner.location?.province].filter(Boolean).join(" · ");
    card.append(heading, summary, category);
    const contact = partner.contact || {};
    const contactLinks = document.createElement("div");
    contactLinks.className = "directory-contact";
    if (contact.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) {
      const emailLink = document.createElement("a"); emailLink.href = "mailto:" + contact.email; emailLink.textContent = contact.email; contactLinks.appendChild(emailLink);
    }
    if (contact.phone && /^[+0-9 ()-]{7,}$/.test(contact.phone)) {
      const phoneLink = document.createElement("a"); phoneLink.href = "tel:" + contact.phone.replace(/[^+0-9]/g, ""); phoneLink.textContent = contact.phone; contactLinks.appendChild(phoneLink);
    }
    if (contact.website) {
      try { const site = new URL(contact.website); if (site.protocol === "https:") { const siteLink = document.createElement("a"); siteLink.href = site.href; siteLink.target = "_blank"; siteLink.rel = "noopener noreferrer"; siteLink.textContent = "Website"; contactLinks.appendChild(siteLink); } } catch {}
    }
    if (contactLinks.childNodes.length) card.appendChild(contactLinks);
    partnerListings.appendChild(card);
  }
}

partnerSearch?.addEventListener("input", renderPartnerDirectory);

async function loadPartnerDirectory() {
  if (!partnerListings || !directoryStatus) return;
  try {
    const endpoint = new URL("/functions/v1/webstart-site", window.location.origin);
    endpoint.searchParams.set("membership_api", "1");
    endpoint.searchParams.set("action", "public_listings");
    endpoint.searchParams.set("tenant_id", "7089b2d0-be09-4c18-b316-54aefcaf8d83");
    const response = await fetch(endpoint, { headers: { apikey: "sb_publishable_3KY--8Y_uuKEdfdumC2txg__OWTRo2p", accept: "application/json" } });
    if (!response.ok) throw new Error("directory_unavailable");
    const data = await response.json();
    approvedPartners = Array.isArray(data.listings) ? data.listings : [];
    directoryStatus.textContent = approvedPartners.length ? approvedPartners.length + " approved workplace partner(s)." : "No approved workplace partners are published yet.";
    renderPartnerDirectory();
  } catch {
    directoryStatus.textContent = "The partner directory service is not available in this preview.";
    renderPartnerDirectory();
  }
}
loadPartnerDirectory();

const newsItems = document.querySelector("#news-items");
const eventItems = document.querySelector("#event-items");
const contentStatus = document.querySelector("#content-status");
const tenantId = "7089b2d0-be09-4c18-b316-54aefcaf8d83";
const publicKey = "sb_publishable_3KY--8Y_uuKEdfdumC2txg__OWTRo2p";

async function fetchPublicItems(action) {
  const endpoint = new URL("/functions/v1/webstart-site", window.location.origin);
  endpoint.searchParams.set("membership_api", "1");
  endpoint.searchParams.set("action", action);
  endpoint.searchParams.set("tenant_id", tenantId);
  const response = await fetch(endpoint, { headers: { apikey: publicKey, accept: "application/json" } });
  if (!response.ok) throw new Error(action + "_unavailable");
  const data = await response.json();
  return Array.isArray(data.items) ? data.items : [];
}
function appendPublicItem(container, title, body, meta) {
  const card = document.createElement("article");
  card.className = "update-card";
  const heading = document.createElement("h3"); heading.textContent = title || "Institutional update";
  const paragraph = document.createElement("p"); paragraph.textContent = body || "";
  const small = document.createElement("small"); small.textContent = meta || "";
  card.append(heading, paragraph, small); container.appendChild(card);
}
async function loadPublicUpdates() {
  if (!newsItems || !eventItems) return;
  try {
    const [news, events] = await Promise.all([fetchPublicItems("public_content"), fetchPublicItems("public_events")]);
    newsItems.replaceChildren(); eventItems.replaceChildren();
    if (!news.length) { const empty=document.createElement("div");empty.className="news-placeholder";empty.textContent="No public news or notices have been published yet.";newsItems.appendChild(empty); }
    for (const item of news) {
      const date = item.publishedAt ? new Date(item.publishedAt).toLocaleDateString("en-ZA",{dateStyle:"medium"}) : "";
      appendPublicItem(newsItems,item.title,item.body,date);
    }
    if (!events.length) { const empty=document.createElement("div");empty.className="news-placeholder";empty.textContent="No upcoming public events have been published yet.";eventItems.appendChild(empty); }
    for (const item of events) {
      const date = item.startsAt ? new Date(item.startsAt).toLocaleString("en-ZA",{dateStyle:"medium",timeStyle:"short"}) : "";
      const venue = item.venue?.display || "";
      appendPublicItem(eventItems,item.title,item.description,[date,venue].filter(Boolean).join(" · "));
    }
    contentStatus.textContent = "News and events shown here are published by authorised EDU-BUILD staff.";
  } catch {
    contentStatus.textContent = "News and events are temporarily unavailable in this preview.";
  }
}
loadPublicUpdates();
