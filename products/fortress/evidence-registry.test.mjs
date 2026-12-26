import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createEvidenceRegistry } from './evidence-registry.mjs';

function fixture() {
  const records = new Map();
  const audit = [];
  const repository = {
    async transaction(tenantId, work) {
      const pending = [];
      const tx = {
        async insertEvidenceImmutable(record) {
          if (records.has(`${record.tenantId}:${record.evidenceRef}`) || pending.some(item => item.tenantId === record.tenantId && item.evidenceRef === record.evidenceRef)) {
            throw new Error('evidence reference already exists');
          }
          pending.push(record);
        },
        async appendAuditImmutable(event) { pending.push({ __audit: event }); }
      };
      await work(tx);
      for (const item of pending) {
        if (item.__audit) audit.push(item.__audit);
        else records.set(`${item.tenantId}:${item.evidenceRef}`, item);
      }
    },
    async getEvidenceByRef(tenantId, ref) { return records.get(`${tenantId}:${ref}`) ?? null; }
  };
  const { privateKey } = generateKeyPairSync('ed25519');
  const verifier = {
    async verifyAttestation({ payload, signature, issuer }) {
      return signature === `trusted:${issuer}:${payload.evidenceRef}`;
    }
  };
  const registry = createEvidenceRegistry({
    repository,
    verifier,
    proofSigner: { sign: bytes => sign(null, bytes, privateKey).toString('base64') },
    clock: () => new Date('2026-12-26T12:00:00.000Z')
  });
  return { registry, records, audit };
}

const actor = { id: 'fortress-service', tenantId: 'tenant-1', scopes: ['fortress:evidence:write'] };
const attestation = (channel, evidenceRef = `evidence-${channel}`) => ({
  evidenceRef,
  provisioningId: 'provision-123',
  domain: 'customer.example.org',
  channel,
  verifiedAt: '2026-12-26T11:00:00.000Z',
  issuer: 'host-acceptance-verifier',
  evidenceDigest: 'a'.repeat(64),
  signature: `trusted:host-acceptance-verifier:${evidenceRef}`
});

test('records signed evidence immutably and appends an audit event transactionally', async () => {
  const { registry, records, audit } = fixture();
  const result = await registry.recordEvidence({ actor, attestation: attestation('https') });
  assert.equal(result.status, 'verified');
  assert.equal(records.size, 1);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].event, 'ACCEPTANCE_EVIDENCE_RECORDED');
});

test('rejects missing write scope and untrusted signatures', async () => {
  const { registry, records } = fixture();
  await assert.rejects(
    () => registry.recordEvidence({ actor: { id: 'user', tenantId: 'tenant-1', scopes: [] }, attestation: attestation('dns') }),
    /write scope/
  );
  const forged = attestation('dns');
  forged.signature = 'self-asserted';
  await assert.rejects(() => registry.recordEvidence({ actor, attestation: forged }), /signature is invalid/);
  assert.equal(records.size, 0);
});

test('rejects duplicate evidence references instead of overwriting history', async () => {
  const { registry } = fixture();
  const evidence = attestation('content');
  await registry.recordEvidence({ actor, attestation: evidence });
  await assert.rejects(() => registry.recordEvidence({ actor, attestation: evidence }), /already exists/);
});

test('resolves evidence only for its exact provisioning, domain and channel scope', async () => {
  const { registry } = fixture();
  const evidence = attestation('mail');
  await registry.recordEvidence({ actor, attestation: evidence });
  const resolved = await registry.resolveEvidence({
    tenantId: 'tenant-1',
    evidenceRef: evidence.evidenceRef,
    provisioningId: evidence.provisioningId,
    domain: evidence.domain,
    channel: evidence.channel
  });
  assert.deepEqual(
    { status: resolved.status, evidenceRef: resolved.evidenceRef, provisioningId: resolved.provisioningId, domain: resolved.domain, channel: resolved.channel },
    { status: 'verified', evidenceRef: evidence.evidenceRef, provisioningId: evidence.provisioningId, domain: evidence.domain, channel: evidence.channel }
  );
  await assert.rejects(() => registry.resolveEvidence({
    tenantId: 'tenant-1',
    evidenceRef: evidence.evidenceRef,
    provisioningId: 'different-provision',
    domain: evidence.domain,
    channel: evidence.channel
  }), /scope mismatch/);
});

test('evidence references cannot be resolved across tenant boundaries', async () => {
  const { registry } = fixture();
  const evidence = attestation('https');
  await registry.recordEvidence({ actor, attestation: evidence });
  await assert.rejects(() => registry.resolveEvidence({
    tenantId: 'tenant-2',
    evidenceRef: evidence.evidenceRef,
    provisioningId: evidence.provisioningId,
    domain: evidence.domain,
    channel: evidence.channel
  }), /not found or not verified/);
});

test('issues a short-lived signed acceptance proof only after all four records resolve', async () => {
  const { registry } = fixture();
  const refs = {};
  for (const channel of ['https', 'dns', 'content', 'mail']) {
    const evidence = attestation(channel);
    refs[channel] = evidence.evidenceRef;
    await registry.recordEvidence({ actor, attestation: evidence });
  }
  const proof = await registry.createAcceptanceProof({
    tenantId: 'tenant-1',
    provisioningId: 'provision-123',
    domain: 'customer.example.org',
    evidenceRefs: refs
  });
  assert.equal(proof.payload.version, 1);
  assert.equal(proof.payload.provisioningId, 'provision-123');
  assert.equal(Object.keys(proof.payload.evidence).length, 4);
  assert.equal(typeof proof.signature, 'string');
  await assert.rejects(() => registry.createAcceptanceProof({
    tenantId: 'tenant-1',
    provisioningId: 'other-provision',
    domain: 'customer.example.org',
    evidenceRefs: refs
  }), /scope mismatch/);
});

test('detects tampering with stored evidence', async () => {
  const { registry, records } = fixture();
  const evidence = attestation('https');
  await registry.recordEvidence({ actor, attestation: evidence });
  records.set(`tenant-1:${evidence.evidenceRef}`, { ...records.get(`tenant-1:${evidence.evidenceRef}`), domain: 'attacker.example.net' });
  await assert.rejects(() => registry.resolveEvidence({
    tenantId: 'tenant-1',
    evidenceRef: evidence.evidenceRef,
    provisioningId: evidence.provisioningId,
    domain: evidence.domain,
    channel: evidence.channel
  }), /scope mismatch/);
});
