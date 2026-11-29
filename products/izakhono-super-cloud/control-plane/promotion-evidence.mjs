const MAX_EVIDENCE_AGE_MS = 5 * 60 * 1000;

export function evaluatePromotionEvidence(evidence, deploymentId, now = Date.now()) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return { allowed: false, code: 'PROMOTION_EVIDENCE_REQUIRED' };
  if (evidence.deploymentId !== deploymentId) return { allowed: false, code: 'PROMOTION_EVIDENCE_DEPLOYMENT_MISMATCH' };
  const verifiedAt = Date.parse(evidence.verifiedAt || '');
  if (!Number.isFinite(verifiedAt) || verifiedAt > now || now - verifiedAt > MAX_EVIDENCE_AGE_MS) return { allowed: false, code: 'PROMOTION_EVIDENCE_STALE' };
  if (!Array.isArray(evidence.healthChecks) || evidence.healthChecks.length === 0 || evidence.healthChecks.some(check => !check || check.status !== 'passed' || typeof check.name !== 'string' || !check.name.trim())) return { allowed: false, code: 'PROMOTION_HEALTH_CHECKS_INCOMPLETE' };
  if (!evidence.rollback || evidence.rollback.verified !== true || typeof evidence.rollback.recordId !== 'string' || !evidence.rollback.recordId.trim()) return { allowed: false, code: 'PROMOTION_ROLLBACK_NOT_VERIFIED' };
  return { allowed: true, code: 'PROMOTION_EVIDENCE_VALID' };
}
