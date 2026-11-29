import assert from "node:assert/strict";
import {
  evaluateQuota, resolveIdempotency, transitionJob, validateAuditEvent, validatePolicyDecision
} from "./control-plane";
import type { CloudJob, CloudAuditEvent, QuotaLimit, PolicyDecisionRecord } from "./control-plane";

const job: CloudJob = {
  id: "job_1", tenantId: "tenant_1", projectId: "project_1", actorSubjectId: "user_1",
  operation: "resource.create", resourceKind: "compute.instance", state: "queued",
  idempotencyKey: "key-1", requestFingerprint: "sha256:request-a", correlationId: "corr-1",
  attempt: 0, maxAttempts: 3, createdAt: "2026-11-29T00:00:00.000Z",
  updatedAt: "2026-11-29T00:00:00.000Z"
};
const running = transitionJob(job, "running", "2026-11-29T00:01:00.000Z");
assert.equal(running.attempt, 1);
assert.equal(running.state, "running");
assert.equal(job.state, "queued", "transition must not mutate input");
assert.equal(transitionJob(running, "succeeded", "2026-11-29T00:02:00.000Z").state, "succeeded");
assert.throws(() => transitionJob({ ...job, state: "succeeded" }, "running", "2026-11-29T00:03:00.000Z"));
assert.throws(() => transitionJob({ ...job, attempt: 3 }, "running", "2026-11-29T00:03:00.000Z"));

const idem = {
  tenantId: "tenant_1", projectId: "project_1", operation: "resource.create" as const,
  idempotencyKey: "key-1", requestFingerprint: "sha256:request-a"
};
assert.deepEqual(resolveIdempotency(undefined, idem), { outcome: "new_request" });
assert.deepEqual(resolveIdempotency({ ...idem, jobId: "job_existing" }, idem), {
  outcome: "replay", existingJobId: "job_existing"
});
assert.equal(resolveIdempotency({ ...idem, jobId: "job_existing" }, {
  ...idem, requestFingerprint: "sha256:different"
}).outcome, "conflict");
assert.equal(resolveIdempotency({ ...idem, tenantId: "tenant_other", jobId: "job_existing" }, idem).outcome, "new_request");

const quota: QuotaLimit = {
  tenantId: "tenant_1", projectId: "project_1", resourceKind: "compute.instance",
  limit: 10, used: 4, reserved: 2, observedAt: "2026-11-29T00:00:00.000Z", version: 1
};
assert.deepEqual(evaluateQuota(quota, 3, "2026-11-29T00:00:30.000Z"), {
  allowed: true, code: "QUOTA_AVAILABLE", remaining: 1
});
assert.equal(evaluateQuota(quota, 5, "2026-11-29T00:00:30.000Z").code, "QUOTA_EXCEEDED");
assert.equal(evaluateQuota(quota, 1, "2026-11-29T00:05:00.000Z").code, "QUOTA_DATA_STALE");

const audit: CloudAuditEvent = {
  id: "audit_1", occurredAt: "2026-11-29T00:00:00.000Z", actorSubjectId: "user_1",
  tenantId: "tenant_1", projectId: "project_1", action: "resource:create",
  targetType: "compute.instance", targetId: "instance_1", outcome: "allowed",
  correlationId: "corr-1", evidenceRefs: ["evidence://policy/decision-1"]
};
assert.deepEqual(validateAuditEvent(audit), []);
assert.ok(validateAuditEvent({ ...audit, actorSubjectId: "", evidenceRefs: [""] }).length > 0);

const decision: PolicyDecisionRecord = {
  id: "policy_1", tenantId: "tenant_1", projectId: "project_1", actorSubjectId: "user_1",
  action: "resource:create", outcome: "approval_required", reasonCodes: ["COST_THRESHOLD"],
  evaluatedAt: "2026-11-29T00:00:00.000Z", policyVersion: "v1", approvalId: "approval_1"
};
assert.deepEqual(validatePolicyDecision(decision), []);
assert.ok(validatePolicyDecision({ ...decision, approvalId: undefined }).includes("approvalId:REQUIRED"));

console.log("IZAKHONO CLOUD control plane contract tests: PASS");
