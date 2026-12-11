import test from 'node:test'
import assert from 'node:assert/strict'
import { createEvidenceUploadOrchestrator } from './evidence-upload-orchestrator.mjs'

const input = {
  entity_id: 'iza-ride',
  provider_id: 'provider-0001',
  subject_ref: 'driver-0001',
  evidence_type: 'identity',
  content_type: 'application/pdf',
  vault_ref: '123e4567-e89b-42d3-a456-426614174000',
  bytes: Buffer.from('%PDF-1.7 test'),
}
const receipt = (overrides = {}) => ({
  vault_ref: input.vault_ref, entity_id: input.entity_id,
  provider_id: input.provider_id, subject_ref: input.subject_ref,
  evidence_type: input.evidence_type, content_type: input.content_type,
  byte_size: input.bytes.length, sha256: 'a'.repeat(64), encrypted: true,
  scan_status: 'CLEAN',
  scan_attestation: { vault_ref: input.vault_ref, sha256: 'a'.repeat(64), status: 'CLEAN' },
  ...overrides,
})

test('uploads encrypted evidence before posting its signed CLEAN result to NAV', async () => {
  const calls = []
  const service = createEvidenceUploadOrchestrator({
    vault: { putEvidence: async value => { calls.push(['upload', value.vault_ref]); return receipt() } },
    scanResultBridge: { recordCleanEvidence: async value => {
      calls.push(['registry', value.vault_ref])
      return { evidence_ref: value.vault_ref, scan_status: 'CLEAN' }
    } },
  })
  const result = await service.upload(input)
  assert.deepEqual(calls, [['upload', input.vault_ref], ['registry', input.vault_ref]])
  assert.equal(result.state, 'STORED_AND_REGISTERED_CLEAN')
  assert.equal(result.registry_recorded, true)
})

test('keeps stored evidence pending when scanner is absent or not clean', async () => {
  let registryCalls = 0
  const service = createEvidenceUploadOrchestrator({
    vault: { putEvidence: async () => receipt({ scan_status: 'PENDING', scan_attestation: undefined }) },
    scanResultBridge: { recordCleanEvidence: async () => { registryCalls++; } },
  })
  const result = await service.upload(input)
  assert.equal(result.state, 'STORED_PENDING_SCAN')
  assert.equal(result.registry_recorded, false)
  assert.equal(registryCalls, 0)
})

test('keeps infected and errored scan results blocked, not pending or clean', async () => {
  let registryCalls = 0
  for (const status of ['INFECTED', 'ERROR']) {
    const service = createEvidenceUploadOrchestrator({
      vault: { putEvidence: async () => receipt({ scan_status: status, scan_attestation: undefined }) },
      scanResultBridge: { recordCleanEvidence: async () => { registryCalls++ } },
    })
    const result = await service.upload(input)
    assert.equal(result.state, 'STORED_BLOCKED_SCAN')
    assert.equal(result.registry_recorded, false)
    assert.equal(result.reason, 'SCAN_NOT_CLEAN')
  }
  assert.equal(registryCalls, 0)
})

test('does not report clean when the registry is unavailable after upload', async () => {
  const service = createEvidenceUploadOrchestrator({
    vault: { putEvidence: async () => receipt() },
    scanResultBridge: { recordCleanEvidence: async () => { throw new Error('registry unavailable') } },
  })
  const result = await service.upload(input)
  assert.equal(result.state, 'STORED_PENDING_REGISTRY')
  assert.equal(result.registry_recorded, false)
})

test('holds a mismatched registry receipt for reconciliation', async () => {
  const service = createEvidenceUploadOrchestrator({
    vault: { putEvidence: async () => receipt() },
    scanResultBridge: { recordCleanEvidence: async () => ({ evidence_ref: 'another-ref', scan_status: 'CLEAN' }) },
  })
  const result = await service.upload(input)
  assert.equal(result.state, 'STORED_PENDING_REGISTRY')
  assert.equal(result.reason, 'REGISTRY_RECEIPT_MISMATCH')
})

test('rejects mismatched vault receipts and missing pre-registered references', async () => {
  const service = createEvidenceUploadOrchestrator({
    vault: { putEvidence: async () => receipt({ provider_id: 'provider-other' }) },
    scanResultBridge: { recordCleanEvidence: async () => ({ evidence_ref: input.vault_ref, scan_status: 'CLEAN' }) },
  })
  await assert.rejects(service.upload(input), /mismatched upload receipt/)
  await assert.rejects(service.upload({ ...input, vault_ref: undefined }), /pre-registered evidence vault UUID/)
})

test('requires independent vault and registry adapters', () => {
  assert.throws(() => createEvidenceUploadOrchestrator({}), /vault and authenticated scan-result bridge/)
})
