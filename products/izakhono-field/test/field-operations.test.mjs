import assert from "node:assert/strict";
import {
  assignCustomerTerritory,\n  planTerritoryRoutes,\n  pointInTerritory,\n  captureOrder,
  createVisitEvent,
  distanceKm,
  planVisitRoute,
  summariseFieldTeam,
  syncOfflineEvents
} from "../src/field-operations.mjs";

const start = { latitude: -26.2041, longitude: 28.0473 };
const nearby = { latitude: -26.205, longitude: 28.05 };
const farther = { latitude: -26.3, longitude: 28.1 };
assert.ok(distanceKm(start, nearby) > 0);
assert.ok(distanceKm(start, farther) > distanceKm(start, nearby));

const route = planVisitRoute([
  { customerId: "C-2", location: farther, priority: 2 },
  { customerId: "C-1", location: nearby, priority: 1 }
], start);
assert.equal(route.stops[0].customerId, "C-1");
assert.equal(route.stops[0].sequence, 1);
assert.ok(route.totalDistanceKm > 0);

const now = Date.parse("2026-12-17T10:00:00.000Z");
const goodOrder = captureOrder({
  customerId: "C-100",
  currency: "ZAR",
  stockSnapshotAt: new Date(now - 60_000).toISOString(),
  lines: [{ productId: "SKU-1", quantity: 3, unitPriceMinor: 12500, availableQuantity: 5 }]
}, { now });
assert.equal(goodOrder.totalMinor, 37500);
assert.equal(goodOrder.status, "draft_pending_submission");

const reviewOrder = captureOrder({
  customerId: "C-100",
  stockSnapshotAt: new Date(now - 60 * 60 * 1000).toISOString(),
  lines: [{ productId: "SKU-1", quantity: 9, unitPriceMinor: 1000, availableQuantity: 2 }]
}, { now });
assert.equal(reviewOrder.status, "pending_review");
assert.equal(reviewOrder.reviewReasons.length, 2);

assert.throws(() => captureOrder({
  customerId: "C-100",
  lines: [{ productId: "SKU-1", quantity: 0, unitPriceMinor: 100, availableQuantity: 1 }]
}, { now }), /quantity must be a positive integer/);

const visit = createVisitEvent({
  eventId: "evt-001",
  customerId: "C-100",
  repId: "REP-1",
  outcome: "completed",
  notes: "Discussed new catalogue",
  startedAt: "2026-12-17T09:00:00.000Z",
  endedAt: "2026-12-17T09:20:00.000Z",
  location: start
}, { now });
assert.equal(visit.eventType, "visit.completed");
assert.equal(visit.customerId, "C-100");

const sync = syncOfflineEvents(["evt-001"], [
  { eventId: "evt-001", eventType: "visit.completed" },
  { eventId: "evt-002", eventType: "order.draft" },
  { eventId: "evt-003", eventType: "unknown" },
  { eventType: "visit.completed" }
]);
assert.deepEqual(sync.duplicates, ["evt-001"]);
assert.equal(sync.accepted.length, 1);
assert.equal(sync.rejected.length, 2);


const westTerritory = { id: "T-WEST", active: true, polygon: [[27.9,-26.3],[28.1,-26.3],[28.1,-26.1],[27.9,-26.1]] };
const eastTerritory = { id: "T-EAST", active: true, polygon: [[28.1,-26.3],[28.3,-26.3],[28.3,-26.1],[28.1,-26.1]] };
assert.equal(pointInTerritory({ latitude: -26.2, longitude: 28.0 }, westTerritory.polygon), true);
const assigned = assignCustomerTerritory({ id: "C-TERR", location: { latitude: -26.2, longitude: 28.0 } }, [westTerritory, eastTerritory]);
assert.equal(assigned.status, "assigned");
assert.equal(assigned.territoryId, "T-WEST");
const unassigned = assignCustomerTerritory({ id: "C-OUT", location: { latitude: -26.2, longitude: 29.0 } }, [westTerritory]);
assert.equal(unassigned.status, "unassigned");
const overlapWest = { ...westTerritory, polygon: [[27.9,-26.3],[28.15,-26.3],[28.15,-26.1],[27.9,-26.1]] };\nconst overlapEast = { ...eastTerritory, polygon: [[28.05,-26.3],[28.3,-26.3],[28.3,-26.1],[28.05,-26.1]] };\nconst overlapping = assignCustomerTerritory({ id: "C-OVERLAP", location: { latitude: -26.2, longitude: 28.1 } }, [overlapWest, overlapEast]);
assert.equal(overlapping.status, "ambiguous");
const territoryRoutes = planTerritoryRoutes(
  [{ customerId: "C-1", territoryId: "T-WEST", status: "assigned" }],
  [{ customerId: "C-1", repId: "REP-1", location: nearby }],
  { "REP-1": start }
);
assert.equal(territoryRoutes[0].status, "planned");
assert.equal(territoryRoutes[0].route.stops[0].customerId, "C-1");
\nconst summary = summariseFieldTeam({
  reps: [{ id: "REP-1" }],
  visits: [{ outcome: "completed" }, { outcome: "no_answer" }],
  orders: [goodOrder, reviewOrder],
  followUps: []
});
assert.equal(summary.repCount, 1);
assert.equal(summary.visitCompletionRate, 0.5);
assert.equal(summary.orderValueMinor, 46500);
assert.equal(summary.pendingReviewOrderCount, 1);

console.log("IZAKHONO FIELD domain tests passed");
