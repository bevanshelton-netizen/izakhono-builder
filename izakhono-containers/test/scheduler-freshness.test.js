const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isNodeFresh, selectNode } = require("../engine/scheduler");

test("scheduler rejects missing and stale node heartbeats", () => {
  const now = Date.now();
  assert.equal(isNodeFresh({ name: "no-heartbeat", status: "online" }, now), false);
  assert.equal(isNodeFresh({ name: "stale", status: "online", lastSeen: new Date(now - 91_000).toISOString() }, now), false);
  assert.throws(() => selectNode([{ name: "stale", status: "online", lastSeen: new Date(now - 91_000).toISOString() }], null, now), /no_healthy_nodes/);
});

test("scheduler selects only a fresh heartbeat node", () => {
  const now = Date.now();
  const nodes = [
    { name: "old", status: "online", cpu: 0, memory: 0, workloads: 0, lastSeen: new Date(now - 100_000).toISOString() },
    { name: "fresh", status: "online", cpu: 30, memory: 20, workloads: 2, lastSeen: new Date(now - 5_000).toISOString() }
  ];
  assert.equal(selectNode(nodes, null, now).name, "fresh");
  assert.equal(selectNode(nodes, "fresh", now).name, "fresh");
  assert.throws(() => selectNode(nodes, "old", now), /requested_node_unavailable/);
});
