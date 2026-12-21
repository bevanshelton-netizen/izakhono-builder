export const PAGE_REGISTRY = [
  { slug: "izakhono-one", name: "IZAKHONO ONE", lane: "software", monetization: ["subscriptions", "software-services", "marketplace-commissions"] },
  { slug: "kora", name: "Kora", lane: "music", monetization: ["advertising", "sponsorships", "subscriptions", "tickets", "livestreams", "merchandise"] },
  { slug: "iza-tv", name: "IZA-TV", lane: "media", monetization: ["avod", "svod", "tvod", "advertising", "sponsorships", "ppv"] },
  { slug: "allegro-vibez", name: "Allegro-Vibez", lane: "music-services", monetization: ["artist-promotions", "partnerships", "campaigns"] },
  { slug: "publishing", name: "IZAKHONO Publishing", lane: "publishing", monetization: ["ebooks", "audiobooks", "print", "education-licences"] },
  { slug: "heir-digital", name: "Heir Digital", lane: "agency", monetization: ["marketing-contracts", "web-projects", "managed-services"] },
  { slug: "sheltonair", name: "SheltonAir", lane: "aviation", monetization: ["cargo-enquiries", "freight-contracts", "partnerships"] },
  { slug: "edu-build", name: "Edu-Build Institute Shelton Campuses", lane: "education-customer", monetization: ["enrolments", "tuition", "education-services"], ownership_note: "Separate customer organisation; not an IZAKHONO subsidiary." }
];

const slugPattern = /^[a-z0-9][a-z0-9-]{1,63}$/;
const allowedTypes = new Set(["sale", "refund"]);
const clean = (value, max = 180) => String(value ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);

export function validateRevenueEvent(input = {}) {
  const property = clean(input.property, 64);
  const type = clean(input.type, 16);
  const amount = Number(input.amount);
  const currency = clean(input.currency || "ZAR", 3).toUpperCase();
  const reference = clean(input.payment_reference, 120);
  if (!slugPattern.test(property)) return { ok: false, error: "valid property slug is required" };
  if (!allowedTypes.has(type)) return { ok: false, error: "event type must be sale or refund" };
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) return { ok: false, error: "amount must be greater than zero and no more than 10,000,000" };
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "currency must be a three-letter code" };
  if (!reference) return { ok: false, error: "payment reference is required for an auditable revenue entry" };
  return { ok: true, event: {
    id: clean(input.id, 100),
    property,
    offer: clean(input.offer, 100) || "unspecified",
    type,
    amount_minor: Math.round(amount * 100),
    currency,
    payment_reference: reference,
    verification_status: input.payment_confirmed === true ? "owner_confirmed" : "awaiting_confirmation",
    public_consent: input.public_consent === true,
    public_message: clean(input.public_message, 140),
    recorded_at: clean(input.recorded_at, 40) || new Date().toISOString()
  }};
}

export function summarizeRevenueEvents(events = []) {
  const byProperty = new Map();
  for (const event of events) {
    if (!event || !Number.isInteger(event.amount_minor) || !/^[A-Z]{3}$/.test(event.currency || "")) continue;
    const row = byProperty.get(event.property) || { property: event.property, currency: event.currency, sales: 0, refunds: 0, gross_minor: 0, refunds_minor: 0, net_minor: 0, pending_minor: 0, confirmed: 0, awaiting_confirmation: 0 };
    if (row.currency !== event.currency) continue;
    const confirmed = event.verification_status === "owner_confirmed" || event.verification_status === "provider_confirmed";
    if (event.type === "sale") row.sales++;
    if (event.type === "refund") row.refunds++;
    if (confirmed) {
      if (event.type === "sale") row.gross_minor += event.amount_minor;
      if (event.type === "refund") row.refunds_minor += event.amount_minor;
      row.confirmed++;
    } else {
      row.pending_minor += event.type === "refund" ? -event.amount_minor : event.amount_minor;
      row.awaiting_confirmation++;
    }
    row.net_minor = row.gross_minor - row.refunds_minor;
    byProperty.set(event.property, row);
  }
  return [...byProperty.values()].sort((a, b) => b.net_minor - a.net_minor);
}

export function getPublicProofs(events = [], property = "") {
  return events.filter(event => event && (!property || event.property === property) &&
    event.type === "sale" && event.verification_status === "owner_confirmed" &&
    event.public_consent === true && event.public_message)
    .slice(-5).reverse()
    .map(event => ({ property: event.property, message: event.public_message, recorded_at: event.recorded_at }));
}
