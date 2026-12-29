const MAX_NOTE_LENGTH = 4000;
const DEFAULT_STOCK_MAX_AGE_MS = 15 * 60 * 1000;

function cleanText(value, max = 240) {
  return String(value ?? "").trim().slice(0, max);
}

function validCoordinate(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function assertCoordinate(point, label = "location") {
  if (!point || !validCoordinate(point.latitude, -90, 90) || !validCoordinate(point.longitude, -180, 180)) {
    throw new TypeError(`${label} must contain valid latitude and longitude`);
  }
}

export function distanceKm(a, b) {
  assertCoordinate(a, "origin");
  assertCoordinate(b, "destination");
  const radians = value => value * Math.PI / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Deterministic route ordering using nearest-next distance.
 * This is a planning aid, not a live traffic or road-routing guarantee.
 */
export function planVisitRoute(visits, startLocation) {
  if (!Array.isArray(visits)) throw new TypeError("visits must be an array");
  assertCoordinate(startLocation, "start location");
  const pending = visits.map((visit, index) => {
    assertCoordinate(visit.location, `visit ${index + 1} location`);
    if (!cleanText(visit.customerId, 120)) throw new TypeError("each visit requires customerId");
    return { ...visit, _originalIndex: index };
  });
  const ordered = [];
  let cursor = startLocation;
  let totalDistanceKm = 0;

  while (pending.length) {
    pending.sort((a, b) => {
      const da = distanceKm(cursor, a.location);
      const db = distanceKm(cursor, b.location);
      if (Math.abs(da - db) > 0.000001) return da - db;
      const priority = Number(b.priority ?? 0) - Number(a.priority ?? 0);
      return priority || a._originalIndex - b._originalIndex;
    });
    const next = pending.shift();
    const legDistanceKm = distanceKm(cursor, next.location);
    totalDistanceKm += legDistanceKm;
    const { _originalIndex, ...visit } = next;
    ordered.push({ ...visit, sequence: ordered.length + 1, legDistanceKm: Number(legDistanceKm.toFixed(2)) });
    cursor = next.location;
  }

  return { stops: ordered, totalDistanceKm: Number(totalDistanceKm.toFixed(2)) };
}

/**
 * Creates an order draft from a local catalogue/stock snapshot.
 * Money is integer minor units (e.g. cents). A draft is never a confirmed order.
 */
export function captureOrder(input, { now = Date.now(), maxStockAgeMs = DEFAULT_STOCK_MAX_AGE_MS } = {}) {
  if (!input || !cleanText(input.customerId, 120)) throw new TypeError("customerId is required");
  if (!Array.isArray(input.lines) || input.lines.length === 0) throw new TypeError("at least one order line is required");

  const reviewReasons = [];
  const stockSnapshotAt = input.stockSnapshotAt ? Date.parse(input.stockSnapshotAt) : NaN;
  if (!Number.isFinite(stockSnapshotAt) || now - stockSnapshotAt > maxStockAgeMs || stockSnapshotAt > now + 60_000) {
    reviewReasons.push("Stock snapshot is missing, stale or from the future");
  }

  const lines = input.lines.map((line, index) => {
    const productId = cleanText(line.productId, 120);
    const quantity = Number(line.quantity);
    const unitPriceMinor = Number(line.unitPriceMinor);
    if (!productId) throw new TypeError(`line ${index + 1} requires productId`);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new RangeError(`line ${index + 1} quantity must be a positive integer`);
    if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0) throw new RangeError(`line ${index + 1} unitPriceMinor must be a non-negative integer`);
    const available = Number(line.availableQuantity);
    if (!Number.isSafeInteger(available) || available < 0) {
      reviewReasons.push(`Stock quantity unavailable for ${productId}`);
    } else if (quantity > available) {
      reviewReasons.push(`Requested quantity exceeds cached stock for ${productId}`);
    }
    if (line.priceApproved === false) reviewReasons.push(`Price requires approval for ${productId}`);
    const lineTotalMinor = quantity * unitPriceMinor;
    if (!Number.isSafeInteger(lineTotalMinor)) throw new RangeError(`line ${index + 1} total exceeds safe integer range`);
    return { productId, quantity, unitPriceMinor, lineTotalMinor };
  });

  const totalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
  if (!Number.isSafeInteger(totalMinor)) throw new RangeError("order total exceeds safe integer range");

  return {
    orderId: cleanText(input.orderId, 120) || null,
    customerId: cleanText(input.customerId, 120),
    currency: cleanText(input.currency || "ZAR", 3).toUpperCase(),
    lines,
    totalMinor,
    capturedOffline: Boolean(input.capturedOffline),
    stockSnapshotAt: Number.isFinite(stockSnapshotAt) ? new Date(stockSnapshotAt).toISOString() : null,
    status: reviewReasons.length ? "pending_review" : "draft_pending_submission",
    reviewReasons: [...new Set(reviewReasons)],
    capturedAt: new Date(now).toISOString()
  };
}

export function createVisitEvent(input, { now = Date.now() } = {}) {
  if (!input || !cleanText(input.customerId, 120)) throw new TypeError("customerId is required");
  const eventId = cleanText(input.eventId, 160);
  if (!eventId) throw new TypeError("eventId is required for idempotent sync");
  const outcome = cleanText(input.outcome, 80);
  if (!["completed", "no_answer", "rescheduled", "not_required", "customer_unavailable"].includes(outcome)) {
    throw new TypeError("outcome is not supported");
  }
  const startedAt = input.startedAt ? Date.parse(input.startedAt) : now;
  const endedAt = input.endedAt ? Date.parse(input.endedAt) : now;
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt < startedAt) {
    throw new RangeError("visit timestamps are invalid");
  }
  let location = null;
  if (input.location != null) {
    assertCoordinate(input.location, "visit location");
    location = { latitude: input.location.latitude, longitude: input.location.longitude };
  }
  return {
    eventId,
    eventType: "visit.completed",
    customerId: cleanText(input.customerId, 120),
    repId: cleanText(input.repId, 120) || null,
    outcome,
    notes: cleanText(input.notes, MAX_NOTE_LENGTH),
    followUpAt: input.followUpAt ? new Date(input.followUpAt).toISOString() : null,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    location,
    createdAt: new Date(now).toISOString()
  };
}

/**
 * Idempotent acceptance helper. The caller must persist accepted events durably
 * and enforce tenant scope/authentication before invoking this domain function.
 */
export function syncOfflineEvents(existingEventIds, incomingEvents) {
  if (!Array.isArray(existingEventIds) || !Array.isArray(incomingEvents)) {
    throw new TypeError("existingEventIds and incomingEvents must be arrays");
  }
  const known = new Set(existingEventIds.map(value => cleanText(value, 160)).filter(Boolean));
  const accepted = [];
  const duplicates = [];
  const rejected = [];
  const batch = new Set();

  for (const event of incomingEvents) {
    const eventId = cleanText(event?.eventId, 160);
    if (!eventId) {
      rejected.push({ eventId: null, reason: "Missing eventId" });
      continue;
    }
    if (known.has(eventId) || batch.has(eventId)) {
      duplicates.push(eventId);
      continue;
    }
    if (!["customer.created", "visit.planned", "visit.completed", "order.draft"].includes(event.eventType)) {
      rejected.push({ eventId, reason: "Unsupported eventType" });
      continue;
    }
    batch.add(eventId);
    accepted.push(event);
  }
  return { accepted, duplicates, rejected };
}

export function summariseFieldTeam({ visits = [], orders = [], followUps = [], reps = [] } = {}) {
  const totalOrderMinor = orders.reduce((sum, order) => sum + (Number.isSafeInteger(order.totalMinor) ? order.totalMinor : 0), 0);
  const completedVisits = visits.filter(visit => visit.outcome === "completed").length;
  const overdueFollowUps = followUps.filter(item => item.status !== "done" && item.dueAt && Date.parse(item.dueAt) < Date.now()).length;
  return {
    repCount: reps.length,
    plannedVisitCount: visits.length,
    completedVisitCount: completedVisits,
    visitCompletionRate: visits.length ? Number((completedVisits / visits.length).toFixed(3)) : 0,
    orderCount: orders.length,
    orderValueMinor: totalOrderMinor,
    pendingReviewOrderCount: orders.filter(order => order.status === "pending_review").length,
    overdueFollowUpCount: overdueFollowUps
  };
}

/** Point-in-polygon territory lookup. Polygon is an ordered array of [longitude, latitude] pairs. */
export function pointInTerritory(point, polygon) {
  assertCoordinate(point, "customer location");
  if (!Array.isArray(polygon) || polygon.length < 3) throw new TypeError("territory polygon requires at least three coordinate pairs");
  for (const pair of polygon) {
    if (!Array.isArray(pair) || pair.length !== 2 || !validCoordinate(pair[0], -180, 180) || !validCoordinate(pair[1], -90, 90)) {
      throw new TypeError("territory polygon coordinates must be [longitude, latitude] pairs");
    }
  }
  const x = point.longitude, y = point.latitude;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    const intersects = ((yi > y) !== (yj > y)) &&
      (x < (xj - xi) * (y - yi) / ((yj - yi) || Number.EPSILON) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Assign a customer to the first matching active territory; overlaps are reported, not silently hidden. */
export function assignCustomerTerritory(customer, territories) {
  if (!customer || !cleanText(customer.id, 120)) throw new TypeError("customer id is required");
  assertCoordinate(customer.location, "customer location");
  if (!Array.isArray(territories)) throw new TypeError("territories must be an array");
  const matches = territories.filter(t => t && t.active !== false && pointInTerritory(customer.location, t.polygon));
  if (matches.length > 1) return { customerId: customer.id, territoryId: null, status: "ambiguous", matchingTerritoryIds: matches.map(t => cleanText(t.id, 120)) };
  if (!matches.length) return { customerId: customer.id, territoryId: null, status: "unassigned", matchingTerritoryIds: [] };
  return { customerId: customer.id, territoryId: cleanText(matches[0].id, 120), status: "assigned", matchingTerritoryIds: [cleanText(matches[0].id, 120)] };
}

/** Build route plans per territory and rep; routes are straight-line estimates, not road directions. */
export function planTerritoryRoutes(assignments, visits, startLocations = {}) {
  if (!Array.isArray(assignments) || !Array.isArray(visits)) throw new TypeError("assignments and visits must be arrays");
  const assignmentByCustomer = new Map(assignments.filter(a => a.status === "assigned" && a.territoryId).map(a => [a.customerId, a.territoryId]));
  const groups = new Map();
  for (const visit of visits) {
    const territoryId = assignmentByCustomer.get(visit.customerId);
    if (!territoryId) continue;
    const repId = cleanText(visit.repId, 120) || "unassigned-rep";
    const key = territoryId + "::" + repId;
    if (!groups.has(key)) groups.set(key, { territoryId, repId, visits: [] });
    groups.get(key).visits.push(visit);
  }
  return [...groups.values()].map(group => {
    const start = startLocations[group.repId];
    if (!start) return { ...group, route: null, status: "start_location_required" };
    return { ...group, route: planVisitRoute(group.visits, start), status: "planned" };
  });
}
