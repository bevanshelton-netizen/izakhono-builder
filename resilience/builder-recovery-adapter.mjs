import { createRestorePlan } from "./restore-plan.mjs";
import { executeIsolatedRestore } from "./restore-executor.mjs";

function requireFunction(value, method, label) {
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(label + " must implement " + method + "()");
  }
}

/**
 * Connects BUILDER rollback intent to IRO's plan-only restore and FORTRESS authorization.
 * It never promotes staged recovery data to production.
 */
export function createBuilderRecoveryAdapter({ fortressGate }) {
  requireFunction(fortressGate, "authorize", "FORTRESS recovery gate");

  return Object.freeze({
    planRollback({ manifest, publicKey, objects, targetId, requesterId, purpose = "builder-release-rollback" }) {
      const plan = createRestorePlan({
        manifest,
        publicKey,
        objects,
        targetId,
        requesterId,
        purpose,
      });
      if (plan.status !== "ready-for-isolated-staging") return plan;
      return Object.freeze({
        ...plan,
        origin: "izakhono-native-builder",
        operation: "rollback-to-verified-recovery-point",
        builderProjectId: manifest.assetId,
      });
    },

    async executeRollback({
      plan,
      approval,
      approvalPublicKey,
      sourceStore,
      target,
      validators,
      evidence,
      principal,
      tenantId,
      requesterId,
      approverId,
      now = Date.now(),
    }) {
      if (!plan || plan.origin !== "izakhono-native-builder" ||
          plan.operation !== "rollback-to-verified-recovery-point") {
        throw new Error("rollback plan was not created by the IZAKHONO BUILDER recovery adapter");
      }
      if (!requesterId || requesterId !== plan.requesterId) {
        throw new Error("rollback requester does not match the signed recovery plan");
      }
      if (!approverId || approverId === requesterId) {
        throw new Error("rollback requires a distinct approving actor");
      }
      if (!approval || approval.approvedBy !== approverId || approval.planId !== plan.planId) {
        throw new Error("FORTRESS approver identity must match the signed approval for this exact rollback plan");
      }
      await fortressGate.authorize({
        principal,
        tenantId,
        action: "execute",
        resource: plan.planId,
        requesterId,
        approverId,
        evidenceDigest: plan.verification?.manifestDigest,
      });
      const result = await executeIsolatedRestore({
        plan,
        approval,
        approvalPublicKey,
        sourceStore,
        target,
        validators,
        evidence,
        now,
      });
      return Object.freeze({
        ...result,
        provider: "izakhono-native-builder",
        operation: "isolated-rollback-validation",
        productionPromoted: false,
      });
    },
  });
}
