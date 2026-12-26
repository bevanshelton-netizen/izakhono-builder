import assert from 'node:assert/strict';
import test from 'node:test';
import { createPostgresEvidenceRepository } from './postgres-evidence-repository.mjs';

function fakePool({ failOnAudit = false } = {}) {
  const calls = [];
  const rows = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.startsWith("SELECT set_config")) {
        if (sql === 'COMMIT' && failOnAudit && calls.some(call => call.sql.includes('INSERT INTO fortress_acceptance_audit_events'))) {
          throw new Error('simulated commit failure');
        }
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('INSERT INTO fortress_acceptance_evidence')) {
        rows.push({
          tenant_id: params[0], evidence_ref: params[1], provisioning_id: params[2],
          domain: params[3], channel: params[4], verified_at: params[5], issuer: params[6],
          evidence_digest: params[7], signature: params[8], status: params[9],
          recorded_by: params[10], recorded_at: params[11], record_digest: params[12]
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO fortress_acceptance_audit_events')) return { rows: [], rowCount: 1 };
      if (sql.includes('FROM fortress_acceptance_evidence')) {
        const row = rows.find(item => item.tenant_id === params[0] && item.evidence_ref === params[1]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      throw new Error('unexpected SQL: ' + sql);
    },
    release() { calls.push({ sql: 'RELEASE', params: [] }); }
  };
  return { pool: { async connect() { return client; } }, calls, rows };
}

const evidence = {
  tenantId: 'tenant-1',
  evidenceRef: 'https-check-001',
  provisioningId: 'provision-1',
  domain: 'customer.example.org',
  channel: 'https',
  verifiedAt: '2026-12-26T11:00:00.000Z',
  issuer: 'host-checker',
  evidenceDigest: 'a'.repeat(64),
  signature: 'signed-attestation',
  status: 'verified',
  recordedBy: 'fortress-service',
  recordedAt: '2026-12-26T11:01:00.000Z',
  recordDigest: 'b'.repeat(64)
};

test('PostgreSQL repository writes evidence and audit within one tenant-scoped transaction', async () => {
  const { pool, calls } = fakePool();
  const repository = createPostgresEvidenceRepository(pool);
  await repository.transaction('tenant-1', async tx => {
    await tx.insertEvidenceImmutable(evidence);
    await tx.appendAuditImmutable({
      tenantId: 'tenant-1', event: 'ACCEPTANCE_EVIDENCE_RECORDED',
      actorId: 'fortress-service', evidenceRef: evidence.evidenceRef,
      provisioningId: evidence.provisioningId, domain: evidence.domain,
      channel: evidence.channel, recordDigest: evidence.recordDigest,
      occurredAt: evidence.recordedAt
    });
  });
  assert.equal(calls[0].sql, 'BEGIN');
  assert.match(calls[1].sql, /set_config/);
  assert.ok(calls.some(call => call.sql.includes('INSERT INTO fortress_acceptance_evidence')));
  assert.ok(calls.some(call => call.sql.includes('INSERT INTO fortress_acceptance_audit_events')));
  assert.equal(calls.at(-2).sql, 'COMMIT');
  assert.equal(calls.at(-1).sql, 'RELEASE');
});

test('PostgreSQL repository rolls back when the evidence transaction fails', async () => {
  const { pool, calls } = fakePool({ failOnAudit: true });
  const repository = createPostgresEvidenceRepository(pool);
  await assert.rejects(() => repository.transaction('tenant-1', async tx => {
    await tx.insertEvidenceImmutable(evidence);
    await tx.appendAuditImmutable({
      tenantId: 'tenant-1', event: 'ACCEPTANCE_EVIDENCE_RECORDED',
      actorId: 'fortress-service', evidenceRef: evidence.evidenceRef,
      provisioningId: evidence.provisioningId, domain: evidence.domain,
      channel: evidence.channel, recordDigest: evidence.recordDigest,
      occurredAt: evidence.recordedAt
    });
  }), /simulated commit failure/);
  assert.ok(calls.some(call => call.sql === 'ROLLBACK'));
  assert.equal(calls.at(-1).sql, 'RELEASE');
});

test('PostgreSQL lookup requires explicit tenant scope', async () => {
  const { pool, calls, rows } = fakePool();
  const repository = createPostgresEvidenceRepository(pool);
  await repository.transaction('tenant-1', tx => tx.insertEvidenceImmutable(evidence));
  const found = await repository.getEvidenceByRef('tenant-1', evidence.evidenceRef);
  assert.equal(found.tenantId, 'tenant-1');
  assert.ok(calls.some(call => call.sql.includes('WHERE tenant_id=$1 AND evidence_ref=$2')));
  assert.equal(await repository.getEvidenceByRef('tenant-2', evidence.evidenceRef), null);
});
