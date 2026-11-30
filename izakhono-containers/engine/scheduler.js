function isNodeFresh(node, now = Date.now()) {
  const lastSeen = Date.parse(node.lastSeen || "");
  return node.status === "online" && Number.isFinite(lastSeen) && now - lastSeen >= 0 && now - lastSeen < 90_000;
}

function scoreNode(node) {
  const cpu = Number(node.cpu || 0);
  const memory = Number(node.memory || 0);
  const workloads = Number(node.workloads || 0);
  return (cpu * 1.2) + (memory * 1.1) + (workloads * 4);
}

function selectNode(nodes, requestedName, now = Date.now()) {
  const eligible = nodes.filter(n => isNodeFresh(n, now));
  if (requestedName) {
    const exact = eligible.find(n => n.name === requestedName);
    if (!exact) throw new Error("requested_node_unavailable");
    return exact;
  }

  if (!eligible.length) throw new Error("no_healthy_nodes");
  return [...eligible].sort((a,b) => scoreNode(a) - scoreNode(b))[0];
}

module.exports = { scoreNode, isNodeFresh, selectNode };
