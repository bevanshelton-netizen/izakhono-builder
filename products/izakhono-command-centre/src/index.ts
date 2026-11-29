/**
 * IZAKHONO Universal Command Centre — shared governance foundation.
 * Pure domain logic only: persistence and transport adapters remain separate.
 */
export type ProjectKind =
  | 'PHYSICAL_CONSTRUCTION' | 'DIGITAL_PRODUCT' | 'HOSTING_INFRASTRUCTURE'
  | 'BUSINESS_SYSTEM' | 'AI_SYSTEM' | 'INTEGRATION';

export type ProjectStatus =
  | 'INTAKE' | 'PLANNED' | 'IN_PROGRESS' | 'BLOCKED'
  | 'IN_VERIFICATION' | 'ACCEPTED' | 'OPERATIONAL' | 'RETIRED';

export type Severity = 'P1' | 'P2' | 'P3' | 'P4';
export type IncidentStatus =
  | 'DETECTED' | 'CLASSIFIED' | 'ASSIGNED' | 'ACKNOWLEDGED'
  | 'INVESTIGATING' | 'AWAITING_APPROVAL' | 'RESOLVED'
  | 'VERIFYING' | 'CLOSED' | 'REOPENED';

export interface ProjectRecord {
  id: string;
  name: string;
  kind: ProjectKind;
  status: ProjectStatus;
  ownerId: string;
  accountableSupervisorId: string;
  createdAt: string;
}

export interface SoftwareNodeBinding {
  logicalNodeId: 'NODE01';
  identityType: 'software-runtime';
  runtimeHost: string;
  runtimeHostIsSeparate: true;
}

export interface AssetRecord {
  id: string;
  projectId: string;
  name: string;
  assetType: 'SOFTWARE' | 'EXECUTION_ENVIRONMENT' | 'PHYSICAL_ASSET' | 'SERVICE';
  logicalNodeId?: 'NODE01';
  runtimeBinding?: SoftwareNodeBinding;
}

export interface IncidentRecord {
  id: string;
  projectId: string;
  assetId?: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  assignedTo?: string;
  detectedAt: string;
  acknowledgedAt?: string;
  approvalId?: string;
  resolution?: string;
  verificationEvidence?: string[];
  closedAt?: string;
  history: Array<{ from: IncidentStatus | null; to: IncidentStatus; actorId: string; at: string; note?: string }>;
}

export interface CompletionGate {
  scopeAccepted: boolean;
  requiredInspectionsPassed: boolean;
  requiredTestsPassed: boolean;
  blockingDefectsResolved: boolean;
  complianceEvidenceRecorded: boolean;
  handoverComplete: boolean;
  independentVerificationComplete: boolean;
  ownerApprovalRecorded: boolean;
}

const transitions: Record<IncidentStatus, IncidentStatus[]> = {
  DETECTED: ['CLASSIFIED'],
  CLASSIFIED: ['ASSIGNED'],
  ASSIGNED: ['ACKNOWLEDGED'],
  ACKNOWLEDGED: ['INVESTIGATING'],
  INVESTIGATING: ['AWAITING_APPROVAL', 'RESOLVED'],
  AWAITING_APPROVAL: ['INVESTIGATING', 'RESOLVED'],
  RESOLVED: ['VERIFYING', 'REOPENED'],
  VERIFYING: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: ['CLASSIFIED', 'ASSIGNED'],
};

export function validateSoftwareNodeBinding(binding: SoftwareNodeBinding): void {
  if (binding.logicalNodeId !== 'NODE01' || binding.identityType !== 'software-runtime') {
    throw new Error('NODE01 must retain its software-runtime identity');
  }
  if (!binding.runtimeHost || !binding.runtimeHost.trim() || binding.runtimeHostIsSeparate !== true) {
    throw new Error('NODE01 requires a separately identified, verified runtime host');
  }
  if (binding.runtimeHost.trim().toUpperCase() === 'NODE01') {
    throw new Error('NODE01 cannot be used as an execution-environment locator');
  }
}

export function canCloseProject(gate: CompletionGate): { allowed: boolean; missing: (keyof CompletionGate)[] } {
  const missing = (Object.keys(gate) as (keyof CompletionGate)[]).filter((key) => gate[key] !== true);
  return { allowed: missing.length === 0, missing };
}

export function transitionIncident(
  incident: IncidentRecord,
  next: IncidentStatus,
  actorId: string,
  at: string,
  options: { note?: string; assignedTo?: string; approvalId?: string; verificationEvidence?: string[]; resolution?: string } = {},
): IncidentRecord {
  if (!actorId.trim()) throw new Error('An accountable actor is required');
  if (!transitions[incident.status].includes(next)) {
    throw new Error(`Invalid incident transition: ${incident.status} -> ${next}`);
  }
  if (next === 'ASSIGNED' && !options.assignedTo?.trim()) {\n    throw new Error('An assignee is required when assigning an incident');\n  }\n  if (next === 'ACKNOWLEDGED' && !(incident.assignedTo || options.assignedTo)) {
    throw new Error('An incident must be assigned before acknowledgement');
  }
  if (next === 'RESOLVED') {
    if (incident.status === 'AWAITING_APPROVAL' && !options.approvalId) {
      throw new Error('Required human approval must be recorded before resolution');
    }
    if (!options.resolution?.trim()) throw new Error('A resolution summary is required');
  }
  if (next === 'CLOSED' && (!options.verificationEvidence || options.verificationEvidence.length === 0)) {
    throw new Error('Verified evidence is required before incident closure');
  }

  const updated: IncidentRecord = {
    ...incident,
    status: next,
    history: [...incident.history, {
      from: incident.status, to: next, actorId, at,
      ...(options.note ? { note: options.note } : {}),
    }],
  };
  if (options.assignedTo) updated.assignedTo = options.assignedTo;\n  if (options.approvalId) updated.approvalId = options.approvalId;
  if (options.resolution) updated.resolution = options.resolution;
  if (options.verificationEvidence) updated.verificationEvidence = [...options.verificationEvidence];
  if (next === 'ACKNOWLEDGED') updated.acknowledgedAt = at;
  if (next === 'CLOSED') updated.closedAt = at;
  return updated;
}

export function buildCommandCentreSnapshot(
  projects: ProjectRecord[],
  incidents: IncidentRecord[],
  assets: AssetRecord[],
  generatedAt = new Date().toISOString(),
) {
  const openIncidents = incidents.filter((incident) => incident.status !== 'CLOSED');
  return {
    schema: 'izakhono.command-centre.snapshot/v1' as const,
    generatedAt,
    projects: {
      total: projects.length,
      active: projects.filter((project) => ['IN_PROGRESS', 'BLOCKED', 'IN_VERIFICATION'].includes(project.status)).length,
      blocked: projects.filter((project) => project.status === 'BLOCKED').length,
      operational: projects.filter((project) => project.status === 'OPERATIONAL').length,
    },
    assets: { total: assets.length },
    incidents: {
      open: openIncidents.length,
      p1: openIncidents.filter((incident) => incident.severity === 'P1').length,
      p2: openIncidents.filter((incident) => incident.severity === 'P2').length,
      p3: openIncidents.filter((incident) => incident.severity === 'P3').length,
      p4: openIncidents.filter((incident) => incident.severity === 'P4').length,
    },
  };
}
