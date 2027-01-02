export const FORTRESS_LAYERS = [
  "External exposure", "Network protection", "Infrastructure integrity", "Identity and access",
  "Application security", "Data protection", "Secrets and cryptography", "Software supply chain",
  "Monitoring and intelligence", "Incident response", "Continuity and resilience", "Governance and assurance",
] as const;
export type LayerStatus = "PENDING" | "INSPECTING" | "TESTING" | "REMEDIATING" | "RETESTING" | "VERIFIED" | "RISK_ACCEPTED" | "BLOCKED" | "NEEDS_REVISIT";
export interface Evidence { id: string; kind: "inspection" | "test" | "remediation" | "retest" | "approval" | "guardian-event"; digest: string; recordedAt: string; summary: string; }
export interface Finding { id: string; severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO"; state: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "RISK_ACCEPTED"; }
export interface Layer { layerId: number; status: LayerStatus; evidence: Evidence[]; findings: Finding[]; dependencies: number[]; lastReviewedAt?: string; verifiedAt?: string; riskAcceptedBy?: string; }
export interface CycleEvent { id: string; type: "LAYER_STATUS_CHANGED" | "LAYER_REOPENED" | "CYCLE_COMPLETED" | "CYCLE_RESTARTED" | "GUARDIAN_SIGNAL"; layerId?: number; at: string; detail: string; }
export interface AssuranceCycle { schemaVersion: "1.0"; tenantId: string; cycleId: string; cycleNumber: number; status: "ACTIVE" | "BLOCKED" | "COMPLETED"; currentLayerId: number; layers: Layer[]; events: CycleEvent[]; startedAt: string; completedAt?: string; }
export class AssuranceCycleError extends Error { constructor(message: string) { super(message); this.name = "AssuranceCycleError"; } }
const valid = (id: number) => Number.isInteger(id) && id >= 1 && id <= 12;
const time = (value?: string) => { const v = value || new Date().toISOString(); if (!Number.isFinite(Date.parse(v))) throw new AssuranceCycleError("Invalid ISO timestamp."); return v; };
const validateEvidence = (evidence: Evidence[]) => {
  const ids = new Set<string>();
  for (const item of evidence) {
    if (!item.id?.trim() || ids.has(item.id) || !/^[a-f0-9]{64}$/i.test(item.digest) ||
        !item.summary?.trim() || !Number.isFinite(Date.parse(item.recordedAt))) {
      throw new AssuranceCycleError("Evidence requires a unique ID, SHA-256 digest, valid timestamp and summary.");
    }
    ids.add(item.id);
  }
};
const addEvent = (c: AssuranceCycle, type: CycleEvent["type"], detail: string, at: string, layerId?: number): CycleEvent =>
  ({ id: c.cycleId + ":event:" + (c.events.length + 1), type, detail, at, ...(layerId ? { layerId } : {}) });
export function createAssuranceCycle(input: { tenantId: string; cycleId: string; now?: string }): AssuranceCycle {
  if (!input.tenantId.trim() || !input.cycleId.trim()) throw new AssuranceCycleError("tenantId and cycleId are required.");
  const at = time(input.now);
  return { schemaVersion: "1.0", tenantId: input.tenantId, cycleId: input.cycleId, cycleNumber: 1, status: "ACTIVE",
    currentLayerId: 1, startedAt: at, events: [], layers: FORTRESS_LAYERS.map((_, i) =>
      ({ layerId: i + 1, status: "PENDING", evidence: [], findings: [], dependencies: i ? [i] : [] })) };
}
export function updateLayer(c: AssuranceCycle, id: number, update: {
  status: LayerStatus; evidence?: Evidence[]; findings?: Finding[]; now?: string; riskAcceptedBy?: string;
}): AssuranceCycle {
  if (c.status === "COMPLETED") throw new AssuranceCycleError("Completed cycles are immutable.");
  if (!valid(id)) throw new AssuranceCycleError("Unknown FORTRESS layer.");
  const at = time(update.now), old = c.layers[id - 1], evidence = update.evidence ?? old.evidence, findings = update.findings ?? old.findings;\n  validateEvidence(evidence);
  if (update.status === "VERIFIED" || update.status === "RISK_ACCEPTED") {
    if (!evidence.some(e => e.kind === "inspection") || !evidence.some(e => e.kind === "test")) {
      throw new AssuranceCycleError("Verification requires inspection and test evidence.");
    }
  }
  if (update.status === "VERIFIED") {
    const retests = evidence.filter(e => e.kind === "retest").sort((a,b) => Date.parse(a.recordedAt)-Date.parse(b.recordedAt));
    const latestRetest = retests.at(-1);
    const latestChange = evidence.filter(e => e.kind === "inspection" || e.kind === "test" || e.kind === "remediation")
      .sort((a,b) => Date.parse(a.recordedAt)-Date.parse(b.recordedAt)).at(-1);
    if (!latestRetest || !/^(pass|passed|success|verified)(\b|:)/i.test(latestRetest.summary.trim()) ||
        (latestChange && Date.parse(latestRetest.recordedAt) < Date.parse(latestChange.recordedAt))) {
      throw new AssuranceCycleError("Verification requires a passing retest after the latest inspection, test or remediation.");
    }
    if (findings.some(f => f.state !== "RESOLVED")) throw new AssuranceCycleError("All findings must be resolved before verification.");
  }
  if (update.status === "RISK_ACCEPTED") {
    if (!update.riskAcceptedBy?.trim() || !evidence.some(e => e.kind === "approval")) throw new AssuranceCycleError("Risk acceptance requires named approver and approval evidence.");
    if (findings.some(f => f.state === "OPEN" || f.state === "IN_PROGRESS")) throw new AssuranceCycleError("Every unresolved finding must be explicitly risk-accepted.");
    if (findings.some(f => f.severity === "CRITICAL" && f.state !== "RESOLVED")) throw new AssuranceCycleError("Critical findings cannot be risk-accepted.");
  }
  const layer: Layer = { ...old, status: update.status, evidence, findings, lastReviewedAt: at,
    verifiedAt: update.status === "VERIFIED" ? at : old.verifiedAt,
    riskAcceptedBy: update.status === "RISK_ACCEPTED" ? update.riskAcceptedBy : old.riskAcceptedBy };
  return { ...c, status: update.status === "BLOCKED" ? "BLOCKED" : "ACTIVE",
    layers: c.layers.map(x => x.layerId === id ? layer : x),
    events: [...c.events, addEvent(c, "LAYER_STATUS_CHANGED", "Layer " + id + " -> " + update.status, at, id)] };
}
export function reopenLayers(c: AssuranceCycle, ids: number[], reason: string, now?: string): AssuranceCycle {
  if (c.status === "COMPLETED") throw new AssuranceCycleError("Completed cycles are immutable.");
  if (!reason.trim() || !ids.length || ids.some(id => !valid(id))) throw new AssuranceCycleError("Reason and valid impacted layer IDs are required.");
  const at = time(now); let next = c;
  for (const id of [...new Set(ids)].sort((a,b) => a-b)) {
    const old = next.layers[id - 1], layer = { ...old, status: "NEEDS_REVISIT" as const, evidence: old.evidence.filter(item => item.kind === "remediation"), verifiedAt: undefined, riskAcceptedBy: undefined, lastReviewedAt: at };
    next = { ...next, layers: next.layers.map(x => x.layerId === id ? layer : x),
      events: [...next.events, addEvent(next, "LAYER_REOPENED", reason, at, id)] };
  }
  return { ...next, status: "ACTIVE", currentLayerId: Math.min(c.currentLayerId, ...ids) };
}
export function applyGuardianSignal(c: AssuranceCycle, signal: { id: string; summary: string; affectedLayerIds: number[]; digest: string; now?: string }): AssuranceCycle {
  if (!signal.id?.trim() || !/^[a-f0-9]{64}$/i.test(signal.digest) || !signal.summary?.trim()) {
    throw new AssuranceCycleError("GUARDIAN signal ID, digest and summary are required.");
  }
  if (cycle.events.some(event => event.type === "GUARDIAN_SIGNAL" && event.detail.startsWith(signal.id + "|"))) {
    throw new AssuranceCycleError("Duplicate GUARDIAN signal rejected.");
  }
  const at = time(signal.now);
  let next = reopenLayers(c, signal.affectedLayerIds, "GUARDIAN: " + signal.summary, at);
  next = { ...next, layers: next.layers.map(layer => signal.affectedLayerIds.includes(layer.layerId)
    ? { ...layer, evidence: [...layer.evidence, { id: signal.id, kind: "guardian-event", digest: signal.digest, recordedAt: at, summary: signal.summary }] } : layer),
    events: [...next.events, addEvent(next, "GUARDIAN_SIGNAL", signal.id + "|" + signal.summary, at)] };
  return next;
}
export function advanceCycle(c: AssuranceCycle, now?: string): AssuranceCycle {
  if (c.status === "COMPLETED") throw new AssuranceCycleError("Cycle already completed.");
  const layer = c.layers[c.currentLayerId - 1];
  if (layer.status !== "VERIFIED" && layer.status !== "RISK_ACCEPTED") throw new AssuranceCycleError("Current layer must be verified before advancing.");
  if (layer.findings.some(f => f.state === "OPEN" || f.state === "IN_PROGRESS")) throw new AssuranceCycleError("Open findings prevent advancing.");
  if (c.currentLayerId < 12) return { ...c, currentLayerId: c.currentLayerId + 1, status: "ACTIVE" };
  if (c.layers.some(l => l.findings.some(f => f.severity === "CRITICAL" && f.state !== "RESOLVED"))) throw new AssuranceCycleError("Unresolved critical findings block cycle completion.");
  const at = time(now);
  return { ...c, status: "COMPLETED", completedAt: at, events: [...c.events, addEvent(c, "CYCLE_COMPLETED", "Cycle " + c.cycleNumber + " completed.", at)] };
}
export function restartCycle(c: AssuranceCycle, nextId: string, now?: string): AssuranceCycle {
  if (c.status !== "COMPLETED") throw new AssuranceCycleError("Only a completed cycle can restart.");
  const at = time(now), next = createAssuranceCycle({ tenantId: c.tenantId, cycleId: nextId, now: at });
  return { ...next, cycleNumber: c.cycleNumber + 1,
    events: [addEvent(next, "CYCLE_RESTARTED", "Cycle " + (c.cycleNumber + 1) + " restarted at layer 1.", at)] };
}
export function cycleReadiness(c: AssuranceCycle) {
  const current = c.layers[c.currentLayerId - 1];
  return { completedLayers: c.layers.filter(l => l.status === "VERIFIED" || l.status === "RISK_ACCEPTED").length,
    totalLayers: 12, openCritical: c.layers.reduce((n,l) => n + l.findings.filter(f => f.severity === "CRITICAL" && f.state !== "RESOLVED").length, 0),
    openHigh: c.layers.reduce((n,l) => n + l.findings.filter(f => f.severity === "HIGH" && (f.state === "OPEN" || f.state === "IN_PROGRESS")).length, 0),
    readyToAdvance: current.status === "VERIFIED" || current.status === "RISK_ACCEPTED" };
}
