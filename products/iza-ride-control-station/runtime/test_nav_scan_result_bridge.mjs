import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { createNavScanResultBridge } from './nav-scan-result-bridge.mjs'

const attestationSecret = 'a'.repeat(32)
const registryHmacSecret = 'b'.repeat(32)
const scanned_at = new Date().toISOString()
const receipt = {
  encrypted: true, scan_status: 'CLEAN',
  entity_id: 'entity_12345678', provider_id: 'provider_12345678',
  vault_ref: '123e4567-e89b-42d3-a456-426614174000',
  sha256: createHash('sha256').update('sample').digest('hex'),
}
const message = [receipt.vault_ref, receipt.sha256, 'CLEAN', scanned_at].join('|')
receipt.scan_attestation = {
  vault_ref: receipt.vault_ref, sha256: receipt.sha256, status: 'CLEAN', scanned_at,
  signature: createHmac('sha256', attestationSecret).update(message).digest('hex'),
}

test('posts only a verified stored receipt using scanner-role request authentication', async () => {
  let request
  const bridge = createNavScanResultBridge({
    registryUrl: 'https://nav.example.test', scannerRef: 'scanner_12345678',
    registryHmacSecret, attestationSecret,
    fetchImpl: async (url, options) => {
      request = { url, options }
      return { ok: true, json: async () => ({ recorded: true, scan_status: 'CLEAN' }) }
    },
  })
  const result = await bridge.recordCleanEvidence(receipt)
  assert.equal(result.recorded, true)
  assert.match(request.url, /provider_12345678\/evidence\//)
  assert.equal(request.options.headers['x-izakhono-client'], 'scanner')
  const body = JSON.parse(request.options.body)
  assert.equal(body.entity_id, receipt.entity_id)
  assert.equal(body.sha256, receipt.sha256)
  assert.equal(body.scanner_ref, 'scanner_12345678')
  const digest = createHash('sha256').update(request.options.body).digest('hex')
  const canonical = [request.options.headers['x-izakhono-timestamp'],
    request.options.headers['x-izakhono-nonce'], 'POST',
    new URL(request.url).pathname, digest].join('.')
  const expected = createHmac('sha256', registryHmacSecret).update(canonical).digest('hex')
  assert.equal(request.options.headers['x-izakhono-signature'], expected)
})

test('rejects a forged attestation before making a registry request', async () => {
  let called = false
  const forged = structuredClone(receipt)
  forged.scan_attestation.signature = '0'.repeat(64)
  const bridge = createNavScanResultBridge({
    registryUrl: 'https://nav.example.test', scannerRef: 'scanner_12345678',
    registryHmacSecret, attestationSecret,
    fetchImpl: async () => { called = true; return { ok: true, json: async () => ({}) } },
  })
  await assert.rejects(() => bridge.recordCleanEvidence(forged), /signature is invalid/)
  assert.equal(called, false)
})

test('rejects pending or unencrypted receipts', async () => {
  const bridge = createNavScanResultBridge({
    registryUrl: 'https://nav.example.test', scannerRef: 'scanner_12345678',
    registryHmacSecret, attestationSecret, fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
  })
  await assert.rejects(() => bridge.recordCleanEvidence({ ...receipt, scan_status: 'PENDING' }), /stored, encrypted and CLEAN/)
  await assert.rejects(() => bridge.recordCleanEvidence({ ...receipt, encrypted: false }), /stored, encrypted and CLEAN/)
})

test('fails closed when the NAV registry rejects the result', async () => {
  const bridge = createNavScanResultBridge({
    registryUrl: 'https://nav.example.test', scannerRef: 'scanner_12345678',
    registryHmacSecret, attestationSecret,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  })
  await assert.rejects(() => bridge.recordCleanEvidence(receipt), /rejected the scan result/)
})
