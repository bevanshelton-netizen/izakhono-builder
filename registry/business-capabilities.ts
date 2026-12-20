import { ENGINES, type EngineSpec } from "./engines";

export type CapabilityStatus = "registered" | "integrated" | "verified" | "live";
export type BusinessCapability = {
  id: string;
  label: string;
  inspiration: string;
  engineIds: string[];
  status: CapabilityStatus;
  jurisdiction: "south-africa-first" | "international-adapter";
  approvalRequired: boolean;
  externalDependencies: "replaceable-adapter" | "none";
  notes: string[];
};

const C = (
  id: string, label: string, inspiration: string, engineIds: string[],
  notes: string[] = [], jurisdiction: BusinessCapability["jurisdiction"] = "south-africa-first",
): BusinessCapability => ({
  id, label, inspiration, engineIds, status: "registered", jurisdiction,
  approvalRequired: true, externalDependencies: "replaceable-adapter", notes,
});

/**
 * Canonical capability-to-engine map. "registered" means the capability has
 * been specified; it is not evidence that a production feature is integrated
 * or live. Promotion requires test and release evidence.
 */
export const BUSINESS_CAPABILITIES: BusinessCapability[] = [
  C("company-formation", "Company formation", "ZenBusiness", ["identity", "workflow", "documents"], ["CIPC-first; legal filing requires owner approval"]),
  C("tax-identity", "Tax identity and compliance", "IRS EIN", ["identity", "workflow", "documents"], ["SARS-first; EIN is US-specific"]),
  C("business-verification", "Business identity and verification", "D&B DUNS", ["identity", "trust", "evidence"], ["No identifier issuance claim without authorised provider confirmation"]),
  C("funding-readiness", "Funding readiness", "ROK Financial", ["finance", "analytics", "documents"], ["No guaranteed funding or fabricated no-document approval"]),
  C("name-and-domain-studio", "Name and domain studio", "Namelix", ["ai", "domain-registry", "search"], ["Trademark and domain availability require authoritative checks"]),
  C("creative-studio", "Creative studio", "Canva", ["content", "media", "storage"], ["Human approval before external publication"]),
  C("social-command", "Social command", "Hypefury", ["social", "growth", "analytics"], ["Use permitted platform publishing APIs"]),
  C("mail-and-campaigns", "Mail and campaigns", "MailerLite", ["communications", "messaging", "workflow"], ["Consent, unsubscribe and suppression controls"]),
  C("branded-links", "Branded links", "Rebrandly", ["domain-registry", "analytics", "security"], ["Abuse controls and redirect auditing"]),
  C("website-and-app-builder", "Website and application builder", "Typedream", ["developer", "cloud", "content"], ["Versioned builds and evidence-gated publishing"]),
  C("digital-commerce", "Digital commerce and fulfilment", "Gumroad", ["commerce", "payments", "ledger", "billing"], ["iKhokha is the primary payment adapter; fulfilment only after verified settlement"]),
  C("workflow-automation", "Workflow automation", "Zapier", ["workflow", "orchestration", "event-bus"], ["Approval gates for consequential external actions"]),
  C("scheduling", "Scheduling and bookings", "Calendly", ["workflow", "communications", "identity"], ["Calendar providers remain replaceable adapters"]),
  C("copywriting", "Copywriting intelligence", "Copy.ai", ["ai", "content", "knowledge"], ["Drafting capability; human approval before publication"]),
  C("proofreading", "Proofreading and language intelligence", "Grammarly", ["ai", "content", "knowledge"], ["Language review does not certify legal or factual accuracy"]),
];

const engineIds = new Set(ENGINES.map((engine: EngineSpec) => engine.id));

export function validateBusinessCapabilities(
  capabilities: BusinessCapability[] = BUSINESS_CAPABILITIES,
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const capability of capabilities) {
    if (seen.has(capability.id)) errors.push(`duplicate capability id: ${capability.id}`);
    seen.add(capability.id);
    if (!capability.id.trim() || !capability.label.trim()) errors.push("capability id and label are required");
    if (!capability.approvalRequired) errors.push(`${capability.id}: approval gate must remain enabled`);
    if (capability.status === "live") errors.push(`${capability.id}: live status requires external release evidence`);
    for (const engineId of capability.engineIds) {
      if (!engineIds.has(engineId)) errors.push(`${capability.id}: unknown engine id ${engineId}`);
    }
  }
  if (capabilities.length !== 15) errors.push(`expected 15 capabilities, received ${capabilities.length}`);
  return errors;
}

export function getBusinessCapability(id: string): BusinessCapability | undefined {
  return BUSINESS_CAPABILITIES.find((capability) => capability.id === id);
}

export function getCapabilityCoverage() {
  const mapped = new Set(BUSINESS_CAPABILITIES.flatMap((capability) => capability.engineIds));
  return {
    capabilityCount: BUSINESS_CAPABILITIES.length,
    mappedEngineIds: [...mapped].sort(),
    unmappedEngineIds: ENGINES.filter((engine) => !mapped.has(engine.id)).map((engine) => engine.id),
    allCapabilitiesApprovalGated: BUSINESS_CAPABILITIES.every((capability) => capability.approvalRequired),
  };
}
