import { createHash } from "node:crypto";
import {
  canonicalJson,
  releaseEvidenceDigest,
  validateReleaseEvidencePacket
} from "../izakhono-fabric/release-evidence-contract.mjs";

const REQUIRED = ["evidenceResolver", "ownerApprovalVerifier", "signingService", "auditSink"];

function requireMatch(actual, expected, label) {
  if (actual !== expected) throw new Error("FORTRESS rejected " + label + " mismatch");
}

function evidenceDigest(evidence) {
  return createHash("sha256").update(canonicalJson(evidence)).digest("hex");
}

function validateApproval(approval, packet, host, edge, now) {
  if (!approval || approval.approved !== true || approval.decision !== "approved") {
    throw new Error("FORTRESS owner approval is missing or not approved");
  }
  const expected = {
    tenant_id: packet.tenant_id,
    platform_id: packet.platform_id,
    release_id: packet.release.id,
    release_digest: packet.release.digest,
    execution_host_id: packet.execution_host.id,
    host_evidence_ref: packet.host.activation_decision_ref,
    host_evidence_digest: evidenceDigest(host),
    edge_evidence_ref: packet.edge.route_evidence_ref,
    edge_evidence_digest: evidenceDigest(edge)
  };
  for (const [field, value] of Object.entries(expected)) {
    requireMatch(approval[field], value, "owner approval " + field);
  }
  if (typeof approval.approver_id !== "string" || !approval.approver_id.trim()) {
    throw new Error("FORTRESS owner approval must identify the authenticated approver");
  }
  if (typeof approval.approval_id !== "string" || !approval.approval_id.trim() ||
      typeof approval.decision_id !== "string" || !approval.decision_id.trim()) {
    throw new Error("FORTRESS owner approval must identify its immutable approval and decision records");
  }
  if (typeof approval.expires_at !== "string" || !Number.isFinite(Date.parse(approval.expires_at)) ||
      Date.parse(approval.expires_at) <= now || Date.parse(approval.expires_at) > Date.parse(packet.expires_at)) {
    throw new Error("FORTRESS owner approval is expired or has no valid expiry");
  }
  return approval;
}

export function createReleaseEvidenceAuthority(adapters) {
  for (const name of REQUIRED) {
    if (!adapters?.[name]) throw new Error("FORTRESS " + name + " adapter is required");
  }
  if (typeof adapters.evidenceResolver.resolveHost !== "function" ||
      typeof adapters.evidenceResolver.resolveEdge !== "function" ||
      typeof adapters.ownerApprovalVerifier.verifyAndClaim !== "function" ||
      typeof adapters.signingService.signReleaseDigest !== "function" ||
      typeof adapters.auditSink.record !== "function") {
    throw new Error("FORTRESS authority adapter contract is incomplete");
  }

  const now = adapters.now ?? (() => Date.now());

  return {
    async attest(packet) {
      const observedAt = now();
      const validation = validateReleaseEvidencePacket(packet, { now: observedAt });
      if (!validation.valid) {
        throw new Error("FORTRESS rejected release packet: " + validation.errors.join("; "));
      }

      const [host, edge] = await Promise.all([
        adapters.evidenceResolver.resolveHost(packet.host.activation_decision_ref),
        adapters.evidenceResolver.resolveEdge(packet.edge.route_evidence_ref)
      ]);
      if (!host || !edge) throw new Error("FORTRESS could not resolve authoritative HOST and EDGE evidence");

      for (const [evidence, label] of [[host, "HOST"], [edge, "EDGE"]]) {
        requireMatch(evidence.tenant_id, packet.tenant_id, label + " tenant");
        requireMatch(evidence.platform_id, packet.platform_id, label + " platform");
        requireMatch(evidence.release_id, packet.release.id, label + " release id");
        requireMatch(evidence.release_digest, packet.release.digest, label + " release digest");
        requireMatch(evidence.execution_host_id, packet.execution_host.id, label + " execution host");
      }

      requireMatch(host.decision, "READY_FOR_TRUSTED_FINALIZATION", "HOST decision");
      requireMatch(host.public_live, false, "HOST public-live state");
      requireMatch(host.promotion_authorized, false, "HOST promotion state");
      requireMatch(edge.route_id, packet.edge.route_id, "EDGE route id");
      requireMatch(edge.zone_id, packet.edge.zone_id, "EDGE zone id");
      requireMatch(edge.route_status, "verified", "EDGE route status");
      requireMatch(edge.public_activation, false, "EDGE public activation");

      const digest = releaseEvidenceDigest(packet);
      const approval = validateApproval(await adapters.ownerApprovalVerifier.verifyAndClaim({
        attestation_id: digest,
        tenant_id: packet.tenant_id,
        platform_id: packet.platform_id,
        release: packet.release,
        release_id: packet.release.id,
        release_digest: packet.release.digest,
        execution_host: packet.execution_host,
        execution_host_id: packet.execution_host.id,
        host_evidence_ref: packet.host.activation_decision_ref,
        host_evidence_digest: evidenceDigest(host),
        host_evidence: host,
        edge_evidence_ref: packet.edge.route_evidence_ref,
        edge_evidence_digest: evidenceDigest(edge),
        edge_evidence: edge
      }), packet, host, edge, observedAt);

      const signature = await adapters.signingService.signReleaseDigest({
        tenantId: packet.tenant_id,
        platformId: packet.platform_id,
        releaseDigest: digest,
        actor: approval.approver_id
      });
      if (!signature || signature.algorithm !== "Ed25519" ||
          signature.digest !== digest || typeof signature.key_id !== "string" ||
          !signature.key_id.trim() || typeof signature.signature !== "string" ||
          !signature.signature.trim()) {
        throw new Error("FORTRESS signing service returned an invalid release signature");
      }
      const envelope = {
        algorithm: "Ed25519",
        issuer: "FORTRESS",
        key_id: signature.key_id,
        digest,
        signature: signature.signature
      };

      await adapters.auditSink.record({
        action: "release_evidence.attested",
        issuer: "FORTRESS",
        tenant_id: packet.tenant_id,
        platform_id: packet.platform_id,
        release_id: packet.release.id,
        release_digest: digest,
        key_id: signature.key_id,
        host_evidence_ref: packet.host.activation_decision_ref,
        host_evidence_digest: evidenceDigest(host),
        edge_evidence_ref: packet.edge.route_evidence_ref,
        edge_evidence_digest: evidenceDigest(edge),
        owner_approval_id: approval.approval_id,
        owner_decision_id: approval.decision_id,
        approver_id: approval.approver_id,
        occurred_at: new Date(observedAt).toISOString(),
        public_live: false,
        promotion_authorized: false
      });

      return {
        envelope,
        key_id: signature.key_id,
        accepted_for_release_review: true,
        public_live: false,
        promotion_authorized: false
      };
    }
  };
}
