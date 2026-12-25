import {
  signReleaseEvidence,
  validateReleaseEvidencePacket
} from "../izakhono-fabric/release-evidence-contract.mjs";

const REQUIRED = ["evidenceResolver", "ownerApprovalVerifier", "keyRegistry", "auditSink"];

function requireMatch(actual, expected, label) {
  if (actual !== expected) throw new Error("FORTRESS rejected " + label + " mismatch");
}

export function createReleaseEvidenceAuthority(adapters) {
  for (const name of REQUIRED) {
    if (!adapters?.[name]) throw new Error("FORTRESS " + name + " adapter is required");
  }
  if (typeof adapters.evidenceResolver.resolveHost !== "function" ||
      typeof adapters.evidenceResolver.resolveEdge !== "function" ||
      typeof adapters.ownerApprovalVerifier.verify !== "function" ||
      typeof adapters.keyRegistry.getActiveSigningKey !== "function" ||
      typeof adapters.auditSink.record !== "function") {
    throw new Error("FORTRESS authority adapter contract is incomplete");
  }

  const now = adapters.now ?? (() => Date.now());

  return {
    async attest(packet) {
      const validation = validateReleaseEvidencePacket(packet, { now: now() });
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

      const approval = await adapters.ownerApprovalVerifier.verify({
        tenant_id: packet.tenant_id,
        platform_id: packet.platform_id,
        release: packet.release,
        execution_host: packet.execution_host,
        host_evidence: host,
        edge_evidence: edge
      });
      if (!approval || approval.approved !== true ||
          approval.tenant_id !== packet.tenant_id ||
          approval.platform_id !== packet.platform_id ||
          approval.release_digest !== packet.release.digest) {
        throw new Error("FORTRESS owner approval is missing, invalid, or out of scope");
      }

      const signingKey = await adapters.keyRegistry.getActiveSigningKey({
        issuer: "FORTRESS",
        purpose: "portfolio-release-evidence",
        tenant_id: packet.tenant_id,
        platform_id: packet.platform_id
      });
      if (!signingKey || typeof signingKey.key_id !== "string" ||
          !signingKey.key_id.trim() || !signingKey.private_key) {
        throw new Error("FORTRESS trusted signing key is unavailable");
      }

      const envelope = {
        ...signReleaseEvidence(packet, signingKey.private_key),
        key_id: signingKey.key_id
      };
      await adapters.auditSink.record({
        action: "release_evidence.attested",
        issuer: "FORTRESS",
        tenant_id: packet.tenant_id,
        platform_id: packet.platform_id,
        release_id: packet.release.id,
        release_digest: packet.release.digest,
        key_id: signingKey.key_id,
        host_evidence_ref: packet.host.activation_decision_ref,
        edge_evidence_ref: packet.edge.route_evidence_ref,
        owner_approval_id: approval.approval_id ?? null,
        occurred_at: new Date(now()).toISOString(),
        public_live: false,
        promotion_authorized: false
      });

      return {
        envelope,
        key_id: signingKey.key_id,
        accepted_for_release_review: true,
        public_live: false,
        promotion_authorized: false
      };
    }
  };
}
