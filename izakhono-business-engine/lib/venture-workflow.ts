/**
 * IZAKHONO Business Creation Workflow
 *
 * Deterministic, approval-gated venture lifecycle planner.
 * This module creates an execution plan; it does not submit filings,
 * charge customers, publish content, or claim external integrations are live.
 */
export type VentureStage =
  | "brief"
  | "identity"
  | "compliance"
  | "brand"
  | "website"
  | "commerce"
  | "communications"
  | "marketing"
  | "acceptance";

export type StageState = "blocked" | "ready" | "awaiting_approval" | "approved" | "completed";

export type VentureBrief = {
  ventureName: string;
  jurisdiction: "ZA" | "OTHER";
  entityType?: string;
  description: string;
  ownerId: string;
  paymentProvider?: "ikhokha";
};

export type VentureTask = {
  id: VentureStage;
  title: string;
  state: StageState;
  requiresApproval: boolean;
  prerequisites: VentureStage[];
  outputs: string[];
};

export type VenturePlan = {
  id: string;
  brief: VentureBrief;
  status: "draft" | "in_progress" | "awaiting_approval" | "ready_for_acceptance";
  tasks: VentureTask[];
  guardrails: string[];
};

const TASKS: Omit<VentureTask, "state">[] = [
  { id: "brief", title: "Validate venture brief", requiresApproval: false, prerequisites: [], outputs: ["validated-brief"] },
  { id: "identity", title: "Create business identity workspace", requiresApproval: true, prerequisites: ["brief"], outputs: ["business-profile", "ownership-record"] },
  { id: "compliance", title: "Prepare jurisdiction-specific compliance checklist", requiresApproval: true, prerequisites: ["identity"], outputs: ["registration-checklist", "tax-checklist"] },
  { id: "brand", title: "Create name and brand package", requiresApproval: true, prerequisites: ["identity"], outputs: ["name-options", "brand-kit"] },
  { id: "website", title: "Generate website and application draft", requiresApproval: true, prerequisites: ["brand"], outputs: ["site-preview", "content-map"] },
  { id: "commerce", title: "Configure catalogue and payment adapter", requiresApproval: true, prerequisites: ["identity", "website"], outputs: ["product-catalogue", "checkout-config"] },
  { id: "communications", title: "Configure customer communications", requiresApproval: true, prerequisites: ["identity"], outputs: ["mail-domain-checklist", "consent-policy"] },
  { id: "marketing", title: "Prepare marketing launch campaign", requiresApproval: true, prerequisites: ["brand", "website", "communications"], outputs: ["campaign-draft", "content-calendar"] },
  { id: "acceptance", title: "Run release acceptance checks", requiresApproval: true, prerequisites: ["compliance", "website", "commerce", "communications", "marketing"], outputs: ["acceptance-report", "release-candidate"] },
];

const slug = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function createVenturePlan(brief: VentureBrief): VenturePlan {
  if (!brief.ventureName.trim() || !brief.description.trim() || !brief.ownerId.trim()) {
    throw new Error("ventureName, description and ownerId are required");
  }
  if (brief.jurisdiction === "ZA" && brief.paymentProvider && brief.paymentProvider !== "ikhokha") {
    throw new Error("South African payment configuration must use the approved iKhokha adapter");
  }
  const tasks = TASKS.map((task, index) => ({
    ...task,
    state: index === 0 ? "ready" as StageState : "blocked" as StageState,
  }));
  return {
    id: "venture-" + slug(brief.ventureName),
    brief,
    status: "draft",
    tasks,
    guardrails: [
      "No CIPC or SARS submission without explicit owner approval.",
      "No payment activation until provider credentials and webhook verification pass.",
      "No digital fulfilment until payment settlement is independently verified.",
      "No external email or social publication without approval and consent checks.",
      "No production release without security, backup, restore and acceptance evidence.",
      "All external providers are replaceable adapters; IZAKHONO remains the source of truth.",
      "NODE01 is a logical software infrastructure identity, not a physical-device dependency.",
    ],
  };
}

export function approveVentureStage(plan: VenturePlan, stageId: VentureStage): VenturePlan {
  const index = plan.tasks.findIndex((task) => task.id === stageId);
  if (index < 0) throw new Error("Unknown venture stage: " + stageId);
  const task = plan.tasks[index];
  const completedPrerequisites = task.prerequisites.every((id) =>
    plan.tasks.some((candidate) => candidate.id === id && candidate.state === "completed"),
  );
  if (!completedPrerequisites) throw new Error("Prerequisites are not complete for " + stageId);
  if (!task.requiresApproval) return plan;
  const tasks = plan.tasks.map((candidate) =>
    candidate.id === stageId ? { ...candidate, state: "approved" as StageState } : candidate,
  );
  return { ...plan, tasks, status: "in_progress" };
}

export function completeVentureStage(plan: VenturePlan, stageId: VentureStage, evidenceRef: string): VenturePlan {
  if (!evidenceRef.trim()) throw new Error("Evidence reference is required to complete a stage");
  const task = plan.tasks.find((candidate) => candidate.id === stageId);
  if (!task) throw new Error("Unknown venture stage: " + stageId);
  if (task.requiresApproval && task.state !== "approved") throw new Error("Owner approval is required for " + stageId);
  if (!task.prerequisites.every((id) => plan.tasks.some((candidate) => candidate.id === id && candidate.state === "completed"))) {
    throw new Error("Prerequisites are not complete for " + stageId);
  }
  const tasks = plan.tasks.map((candidate) => candidate.id === stageId
    ? { ...candidate, state: "completed" as StageState, outputs: [...candidate.outputs, "evidence:" + evidenceRef] }
    : candidate);
  const allDone = tasks.every((candidate) => candidate.state === "completed");
  const next = tasks.find((candidate) => candidate.state === "blocked" && candidate.prerequisites.every((id) => tasks.some((p) => p.id === id && p.state === "completed")));
  if (next) next.state = "ready";
  return { ...plan, tasks, status: allDone ? "ready_for_acceptance" : "in_progress" };
}
