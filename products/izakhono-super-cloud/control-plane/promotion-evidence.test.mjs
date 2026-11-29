import assert from 'node:assert/strict';
import { evaluatePromotionEvidence } from './promotion-evidence.mjs';

const now = Date.parse('2026-11-29T07:00:00.000Z');
const valid = {
  deploymentId: 'dep_123',
  verifiedAt: new Date(now - 30_000).toISOString(),
  healthChecks: [{ name: 'readiness', status: 'passed' }, { name: 'smoke', status: 'passed' }],
  rollback: { verified: true, recordId: 'rollback_123' },
};
assert.equal(evaluatePromotionEvidence(null, 'dep_123', now).code, 'PROMOTION_EVIDENCE_REQUIRED');
assert.equal(evaluatePromotionEvidence({ health_checks: true, rollback_recorded: true }, 'dep_123', now).allowed, false);
assert.equal(evaluatePromotionEvidence({ ...valid, deploymentId: 'dep_other' }, 'dep_123', now).code, 'PROMOTION_EVIDENCE_DEPLOYMENT_MISMATCH');
assert.equal(evaluatePromotionEvidence({ ...valid, verifiedAt: new Date(now - 6 * 60_000).toISOString() }, 'dep_123', now).code, 'PROMOTION_EVIDENCE_STALE');
assert.equal(evaluatePromotionEvidence({ ...valid, verifiedAt: new Date(now + 1_000).toISOString() }, 'dep_123', now).code, 'PROMOTION_EVIDENCE_STALE');
assert.equal(evaluatePromotionEvidence({ ...valid, healthChecks: [{ name: 'readiness', status: 'failed' }] }, 'dep_123', now).code, 'PROMOTION_HEALTH_CHECKS_INCOMPLETE');
assert.equal(evaluatePromotionEvidence({ ...valid, rollback: { verified: false, recordId: 'rollback_123' } }, 'dep_123', now).code, 'PROMOTION_ROLLBACK_NOT_VERIFIED');
assert.equal(evaluatePromotionEvidence(valid, 'dep_123', now).allowed, true);
console.log('SUPER CLOUD promotion evidence tests passed');
