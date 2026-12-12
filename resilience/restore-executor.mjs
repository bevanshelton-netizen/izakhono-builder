import { sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { canonicalJson, sha256 } from "./manifest.mjs";

function requireFunction(value, method, label) {
  if (!value || typeof value[method] !== "function") throw new TypeError(label + " must implement " + method + "()");
}

export function createRestoreApproval({ plan, approvedBy, approvedAt, expiresAt, privateKey }) {
  if (!plan || typeof plan.planId !== "string") throw new TypeError("valid restore plan is required");
  if (typeof approvedBy !== "string" || !approvedBy.trim()) throw new TypeError("approvedBy is required");
  if (approvedBy === plan.requesterId) throw new Error("restore approval must come from a separate actor");
  if (!Number.isFinite(Date.parse(approvedAt)) || !Number.isFinite(Date.parse(expiresAt))) {
    throw new TypeError("approval timestamps must be valid");
  }
  const payload = {
    schema: "izakhono.iro.restore-approval",
    version: 1,
    planId: plan.planId,
    targetId: plan.targetId,
    planHash: sha256(canonicalJson(plan)),
    approvedBy,
    approvedAt,
    expiresAt,
  };
  return Object.freeze({
    ...payload,
    signature: cryptoSign(null, Buffer.from(canonicalJson(payload)), privateKey).toString("base64"),
  });
}

function verifyApproval(approval, { plan, publicKey, now }) {
  if (!approval || typeof approval !== "object") return "separate-actor approval is missing";
  const { signature, ...payload } = approval;
  if (payload.schema !== "izakhono.iro.restore-approval" || payload.version !== 1) return "approval schema is invalid";
  if (payload.planId !== plan.planId || payload.targetId !== plan.targetId ||
      payload.planHash !== sha256(canonicalJson(plan))) return "approval does not match this exact restore plan";
  if (payload.approvedBy === plan.requesterId) return "approval must come from a separate actor";
  const approvedAt = Date.parse(payload.approvedAt);
  const expiresAt = Date.parse(payload.expiresAt);
  if (!Number.isFinite(approvedAt) || !Number.isFinite(expiresAt) ||
      approvedAt > now || expiresAt <= now || expiresAt <= approvedAt) return "approval is expired or has invalid timestamps";
  try {
    if (!publicKey || !cryptoVerify(null, Buffer.from(canonicalJson(payload)), publicKey, Buffer.from(signature, "base64"))) {
      return "approval signature is invalid";
    }
  } catch {
    return "approval signature is invalid";
  }
  return null;
}

export async function executeIsolatedRestore({
  plan,
  approval,
  approvalPublicKey,
  sourceStore,
  target,
  validators,
  evidence,
  now = Date.now(),
}) {
  if (!plan || plan.status !== "ready-for-isolated-staging" ||
      plan.executionMode !== "plan-only" || plan.approvedForExecution !== false) {
    throw new Error("restore plan is not an eligible unexecuted plan");
  }
  const approvalFailure = verifyApproval(approval, { plan, publicKey: approvalPublicKey, now });
  if (approvalFailure) throw new Error(approvalFailure);
  requireFunction(sourceStore, "get", "recovery object store");
  requireFunction(target, "attest", "isolated target adapter");
  requireFunction(target, "stage", "isolated target adapter");
  requireFunction(target, "verify", "isolated target adapter");
  requireFunction(target, "cleanup", "isolated target adapter");
  if (!Array.isArray(validators) || validators.length === 0 ||
      validators.some((item) => !item || typeof item.name !== "string" || typeof item.run !== "function")) {
    throw new TypeError("named post-restore validators are required");
  }
  const requiredValidators = ["schema", "application-health", "agent-identity-policy"];
  const suppliedNames = new Set(validators.map((item) => item.name));
  const missingValidators = requiredValidators.filter((name) => !suppliedNames.has(name));
  if (missingValidators.length) {
    throw new Error("mandatory post-restore validators are missing: " + missingValidators.join(", "));
  }
  if (suppliedNames.size !== validators.length) throw new Error("post-restore validator names must be unique");
  requireFunction(evidence, "append", "evidence adapter");

  const startedAt = new Date(now).toISOString();
  let stagingStarted = false;
  const staged = [];
  try {
    const attestation = await target.attest();
    if (!attestation || attestation.isolated !== true || attestation.targetId !== plan.targetId ||
        attestation.separateFailureDomain !== true || attestation.productionConnected !== false ||
        typeof attestation.attestorId !== "string" || !attestation.attestorId.trim() ||
        typeof attestation.isolationDomainId !== "string" || !attestation.isolationDomainId.trim() ||
        !Number.isFinite(Date.parse(attestation.attestedAt)) ||
        !Number.isFinite(Date.parse(attestation.expiresAt)) ||
        Date.parse(attestation.attestedAt) > now || Date.parse(attestation.expiresAt) <= now) {
      throw new Error("target isolation attestation failed");
    }
    stagingStarted = true;
    for (const operation of plan.operations) {
      const sourceBytes = await sourceStore.get(operation.objectId);
      const bytes = Buffer.isBuffer(sourceBytes) ? sourceBytes : Buffer.from(sourceBytes);
      if (bytes.byteLength !== operation.expectedSizeBytes ||
          sha256(bytes) !== operation.expectedSha256) {
        throw new Error("source recovery object failed integrity validation: " + operation.objectId);
      }
      const receipt = await target.stage({ ...operation, planId: plan.planId }, bytes);
      if (!receipt || receipt.objectId !== operation.objectId ||
          receipt.sha256 !== operation.expectedSha256 ||
          receipt.sizeBytes !== operation.expectedSizeBytes) {
        throw new Error("staging receipt failed integrity validation: " + operation.objectId);
      }
      staged.push(operation.objectId);
      const checked = await target.verify(operation.objectId, operation.expectedSha256);
      if (!checked || checked.valid !== true || checked.sizeBytes !== operation.expectedSizeBytes) {
        throw new Error("staged object verification failed: " + operation.objectId);
      }
    }
    const validationResults = [];
    for (const validator of validators) {
      const result = await validator.run({ plan, target });
      if (!result || result.valid !== true) throw new Error("post-restore validation failed: " + validator.name);
      validationResults.push({ name: validator.name, valid: true, evidence: result.evidence ?? null });
    }
    const completedAt = new Date().toISOString();
    await evidence.append("isolated-restore-validation-passed", {
      planId: plan.planId,
      targetId: plan.targetId,
      approvedBy: approval.approvedBy,
      stagedObjectIds: staged,
      validationResults,
      startedAt,
      completedAt,
    });
    return Object.freeze({
      status: "isolated-restore-validated",
      productionPromoted: false,
      planId: plan.planId,
      targetId: plan.targetId,
      stagedObjectIds: Object.freeze([...staged]),
      validationResults: Object.freeze(validationResults),
    });
  } catch (error) {
    let cleanupResult = null;
    if (stagingStarted) {
      try {
        cleanupResult = await target.cleanup({ planId: plan.planId, stagedObjectIds: [...staged] });
      } catch (cleanupError) {
        await evidence.append("isolated-restore-cleanup-failed", {
          planId: plan.planId,
          targetId: plan.targetId,
          stagedObjectIds: staged,
          error: String(cleanupError.message ?? cleanupError),
        }).catch(() => {});
        throw new Error("restore failed and isolated staging cleanup also failed: " + cleanupError.message, { cause: error });
      }
    }
    await evidence.append("isolated-restore-failed", {
      planId: plan.planId,
      targetId: plan.targetId,
      stagedObjectIds: staged,
      error: String(error.message ?? error),
      cleanupConfirmed: cleanupResult?.cleaned === true,
    }).catch(() => {});
    throw error;
  }
}
