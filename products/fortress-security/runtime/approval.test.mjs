import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { parseJwks } from './session.mjs';
import { createPostgresApprovalVerifier } from './approval.mjs';

const now = 1_798_500_000;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const jwks = parseJwks(JSON.stringify({ 'approval-2026-01': publicKey.export({ type: 'spki', format: 'pem' }) }));
const consumed = new Set();
const statements = [];
const pool = {
  async connect() {
    return {
      async query(sql, values = []) {
        statements.push(sql.trim().replace(/\s+/g, ' '));
        if (sql.includes('INSERT INTO fortress_change_approval_consumptions')) {
          const key = values[0] + ':' + values[1];
          if (consumed.has(key)) return { rows: [] };
          consumed.add(key);
          return { rows: [{ approval_id: values[1] }] };
        }
        return { rows: [] };
      },
      release() {},
    };
  },
};
const verifier = createPostgresApprovalVerifier({
  pool, jwks, issuer: 'https://identity.izakhono.africa', audience: 'fortress-approvals',
  clock: () => now * 1000,
});
function token(overrides = {}) {
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: 'approval-2026-01' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: 'https://identity.izakhono.africa', aud: 'fortress-approvals',
    typ: 'FORTRESS_CHANGE_APPROVAL', approved: true, action: 'FORTRESS_HARDEN',
    approval_id: 'approval-001', tenant_id: 'tenant-a', layer: 'APPLICATION_SECURITY',
    evidence_reference: 'test-evidence', requester_sub: 'operator-a',
    approver_sub: 'approver-b', approver_role: 'SECURITY_ADMIN',
    iat: now, exp: now + 300, ...overrides,
  })).toString('base64url');
  const payload = header + '.' + claims;
  return payload + '.' + sign(null, Buffer.from(payload), privateKey).toString('base64url');
}
const principal = { id: 'operator-a', tenantId: 'tenant-a', role: 'OWNER', active: true };
const base = {
  tenantId: 'tenant-a', requestingPrincipal: principal,
  layer: 'APPLICATION_SECURITY', evidenceReference: 'test-evidence',
};
assert.equal(await verifier.verify({ ...base, approvalReference: token() }), 'approval-001');
assert.equal(await verifier.verify({ ...base, approvalReference: token() }), false, 'approval replay must be rejected');
assert.equal(await verifier.verify({ ...base, approvalReference: token({ approver_sub: 'operator-a', approval_id: 'approval-002' }) }), false);
assert.equal(await verifier.verify({ ...base, approvalReference: token({ evidence_reference: 'other-evidence', approval_id: 'approval-003' }) }), false);
assert.equal(await verifier.verify({ ...base, approvalReference: token({ tenant_id: 'tenant-b', approval_id: 'approval-004' }) }), false);
assert.ok(statements.some(sql => sql.includes("set_config('app.tenant_id', $1, true)")));
assert.ok(statements.some(sql => sql.includes('ON CONFLICT (tenant_id, approval_id) DO NOTHING')));
console.log('FORTRESS one-time approval tests: PASS');
