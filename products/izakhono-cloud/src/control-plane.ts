import type { CloudRole } from "./authorization";
import type { ResourceKind } from "./resource-contract";

export type TenantStatus = "active" | "suspended";
export type ProjectStatus = "active" | "archived";

export interface CloudTenant {
  id: string;
  name: string;
  status: TenantStatus;
  createdAt: string;
  version: number;
}

export interface CloudProject {
  id: string;
  tenantId: string;
  name: string;
  status: ProjectStatus;
  createdAt: string;
  version: number;
}

export interface CloudMembership {
  id: string;
  tenantId: string;
  projectIds: string[];
  subjectId: string;
  role: CloudRole;
  status: "active" | "revoked";
  createdAt: string;
  version: number;
}

/** A request is accepted only after an upstream identity verifier supplies claims. */
export interface IdentityTrustRequirements {
  trustedIssuer: string;
  expectedAudience: string;
  requireSignatureVerification: true;
  requireExpiryValidation: true;
  requireNotBeforeValidation: true;
  requireTenantMembershipLookup: true;
  requireProjectMembershipLookup: true;
}

export type CloudJobState = "requested" | "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface CloudJob {
  id: string;
  tenantId: string;
  projectId: string;
  actorSubjectId: string;
  operation: "resource.create" | "resource.update" | "resource.delete" | "inventory.refresh";
  resourceKind?: ResourceKind;
  resourceId?: string;
  state: CloudJobState;
  idempotencyKey: string;
  requestFingerprint: string;
  correlationId: string;
  attempt: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: { code: string; message: string; retryable: boolean };
  /** Job payload is a typed reference, never an arbitrary shell command. */
  payloadRef?: string;
}

const JOB_TRANSITIONS: Record<CloudJobState, ReadonlySet<CloudJobState>> = {
  requested: new Set(["queued", "cancelled", "failed"]),
  queued: new Set(["running", "cancelled", "failed"]),
  running: new Set(["succeeded", "failed", "cancelled"]),
  succeeded: new Set(),
  failed: new Set(["queued"]),
  cancelled: new Set()
};

export function transitionJob(job: CloudJob, next: CloudJobState, now: string): CloudJob {
  if (!JOB_TRANSITIONS[job.state]?.has(next)) {
    throw new Error(`Invalid job transition: ${job.state} -> ${next}`);
  }
  if (!Number.isFinite(Date.parse(now))) throw new Error("A valid transition timestamp is required.");
  if (next === "running" && job.attempt >= job.maxAttempts) {
    throw new Error("Job attempt limit reached.");
  }
  const attempt = next === "running" ? job.attempt + 1 : job.attempt;
  return {
    ...job,
    state: next,
    attempt,
    updatedAt: now,
    ...(next === "running" ? { startedAt: now } : {}),
    ...(["succeeded", "failed", "cancelled"].includes(next) ? { finishedAt: now } : {})
  };
}

export interface IdempotencyRecord {
  tenantId: string;
  projectId: string;
  operation: CloudJob["operation"];
  idempotencyKey: string;
  requestFingerprint: string;
  jobId: string;
}

export type IdempotencyResolution =
  | { outcome: "new_request" }
  | { outcome: "replay"; existingJobId: string }
  | { outcome: "conflict"; code: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST" };

export function resolveIdempotency(
  existing: IdempotencyRecord | undefined,
  request: Omit<IdempotencyRecord, "jobId">
): IdempotencyResolution {
  if (!existing) return { outcome: "new_request" };
  const sameScope = existing.tenantId === request.tenantId &&
    existing.projectId === request.projectId &&
    existing.operation === request.operation &&
    existing.idempotencyKey === request.idempotencyKey;
  if (!sameScope) return { outcome: "new_request" };
  return existing.requestFingerprint === request.requestFingerprint
    ? { outcome: "replay", existingJobId: existing.jobId }
    : { outcome: "conflict", code: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST" };
}

export type AuditOutcome = "allowed" | "denied" | "completed" | "failed" | "approval_required";
export interface CloudAuditEvent {
  id: string;
  occurredAt: string;
  actorSubjectId: string;
  tenantId: string;
  projectId: string;
  action: string;
  targetType: string;
  targetId: string;
  outcome: AuditOutcome;
  correlationId: string;
  evidenceRefs: string[];
  metadata?: Record<string, string | number | boolean>;
}

export function validateAuditEvent(event: CloudAuditEvent): string[] {
  const errors: string[] = [];
  for (const key of ["id", "actorSubjectId", "tenantId", "projectId", "action", "targetType", "targetId", "correlationId"] as const) {
    if (typeof event[key] !== "string" || !event[key].trim()) errors.push(`${key}:REQUIRED`);
  }
  if (!Number.isFinite(Date.parse(event.occurredAt))) errors.push("occurredAt:INVALID_TIMESTAMP");
  if (!Array.isArray(event.evidenceRefs) || event.evidenceRefs.some(ref => typeof ref !== "string" || !ref.trim())) {
    errors.push("evidenceRefs:INVALID");
  }
  return errors;
}

export interface QuotaLimit {
  tenantId: string;
  projectId: string;
  resourceKind: ResourceKind;
  limit: number;
  used: number;
  reserved: number;
  observedAt: string;
  version: number;
}

export interface QuotaDecision {
  allowed: boolean;
  code: "QUOTA_AVAILABLE" | "QUOTA_EXCEEDED" | "QUOTA_DATA_STALE" | "QUOTA_INVALID";
  remaining: number;
}

export function evaluateQuota(quota: QuotaLimit, requested: number, now: string, maxAgeMs = 60_000): QuotaDecision {
  if (![quota.limit, quota.used, quota.reserved, requested].every(Number.isSafeInteger) ||
      quota.limit < 0 || quota.used < 0 || quota.reserved < 0 || requested < 1) {
    return { allowed: false, code: "QUOTA_INVALID", remaining: 0 };
  }
  const age = Date.parse(now) - Date.parse(quota.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > maxAgeMs) {
    return { allowed: false, code: "QUOTA_DATA_STALE", remaining: 0 };
  }
  const remaining = Math.max(0, quota.limit - quota.used - quota.reserved);
  return requested <= remaining
    ? { allowed: true, code: "QUOTA_AVAILABLE", remaining: remaining - requested }
    : { allowed: false, code: "QUOTA_EXCEEDED", remaining };
}

export interface CostEstimateReference {
  id: string;
  tenantId: string;
  projectId: string;
  currency: string;
  amountMinor: number;
  billingPeriod: "hour" | "month" | "one_time";
  priceCatalogVersion: string;
  calculatedAt: string;
  validUntil: string;
}

export type PolicyOutcome = "allow" | "deny" | "approval_required";
export interface PolicyDecisionRecord {
  id: string;
  tenantId: string;
  projectId: string;
  actorSubjectId: string;
  action: string;
  outcome: PolicyOutcome;
  reasonCodes: string[];
  evaluatedAt: string;
  policyVersion: string;
  approvalId?: string;
  costEstimateId?: string;
}

export interface ApprovalRecord {
  id: string;
  tenantId: string;
  projectId: string;
  requestedBy: string;
  requiredRole: "owner" | "admin";
  state: "pending" | "approved" | "rejected" | "expired";
  createdAt: string;
  expiresAt: string;
  decidedAt?: string;
  decidedBy?: string;
}

export function validatePolicyDecision(decision: PolicyDecisionRecord): string[] {
  const errors: string[] = [];
  for (const key of ["id", "tenantId", "projectId", "actorSubjectId", "action", "policyVersion"] as const) {
    if (!decision[key].trim()) errors.push(`${key}:REQUIRED`);
  }
  if (!Number.isFinite(Date.parse(decision.evaluatedAt))) errors.push("evaluatedAt:INVALID_TIMESTAMP");
  if (decision.outcome === "approval_required" && !decision.approvalId) errors.push("approvalId:REQUIRED");
  return errors;
}
