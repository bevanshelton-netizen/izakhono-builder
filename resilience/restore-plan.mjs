import { verifyManifest } from "./manifest.mjs";

function required(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(field + " is required");
  return value;
}

export function createRestorePlan({
  manifest,
  publicKey,
  objects,
  targetId,
  requesterId,
  purpose = "disaster-recovery-validation",
}) {
  required(targetId, "targetId");
  required(requesterId, "requesterId");
  required(purpose, "purpose");

  const verification = verifyManifest(manifest, { publicKey, objects });
  if (!verification.valid) {
    return Object.freeze({
      approvedForExecution: false,
      status: "blocked-integrity-failure",
      targetId,
      failures: verification.failures,
      operations: [],
    });
  }
  if (manifest.classification === "restricted" || manifest.classification === "regulated") {
    return Object.freeze({
      approvedForExecution: false,
      status: "blocked-classification-review",
      targetId,
      failures: ["restricted or regulated assets require a separately governed recovery procedure"],
      operations: [],
    });
  }

  const operations = manifest.objects.map((descriptor) => Object.freeze({
    action: "stage-verified-object",
    objectId: descriptor.objectId,
    expectedSha256: descriptor.sha256,
    expectedSizeBytes: descriptor.sizeBytes,
    destination: targetId + "/" + descriptor.objectId,
  }));

  return Object.freeze({
    schema: "izakhono.iro.restore-plan",
    version: 1,
    planId: manifest.assetId + ":" + manifest.release + ":" + targetId,
    status: "ready-for-isolated-staging",
    approvedForExecution: false,
    executionMode: "plan-only",
    targetType: "isolated-staging",
    targetId,
    requesterId,
    purpose,
    source: Object.freeze({
      assetId: manifest.assetId,
      logicalNodeId: manifest.logicalNodeId,
      sourceRevision: manifest.sourceRevision,
      release: manifest.release,
      capturedAt: manifest.capturedAt,
      signerId: manifest.signerId,
    }),
    verification: Object.freeze({
      valid: true,
      verifiedObjects: verification.verifiedObjects,
    }),
    operations: Object.freeze(operations),
    requiredGates: Object.freeze([
      "separate-actor-approval",
      "isolated-target-attestation",
      "destination-capacity-check",
      "key-access-authorisation",
      "post-restore-schema-validation",
      "application-health-validation",
      "agent-identity-and-policy-revalidation",
      "signed-recovery-evidence",
    ]),
  });
}
