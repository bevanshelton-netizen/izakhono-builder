import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,159}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function fail(message) { throw new Error(message) }

function verifyAttestation(attestation, receipt, secret) {
  if (!attestation || attestation.vault_ref !== receipt.vault_ref ||
      attestation.sha256 !== receipt.sha256 || attestation.status !== 'CLEAN' ||
      typeof attestation.scanned_at !== 'string' || typeof attestation.signature !== 'string') {
    fail('A matching CLEAN scanner attestation is required')
  }
  const scannedAt = Date.parse(attestation.scanned_at)
  if (!Number.isFinite(scannedAt) || scannedAt > Date.now() + 300000 ||
      Date.now() - scannedAt > 24 * 60 * 60 * 1000) fail('Scanner attestation is expired or invalid')
  const message = [attestation.vault_ref, attestation.sha256, attestation.status, attestation.scanned_at].join('|')
  const expected = createHmac('sha256', secret).update(message).digest()
  let supplied
  try { supplied = Buffer.from(attestation.signature, 'hex') } catch { fail('Scanner attestation signature is invalid') }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) fail('Scanner attestation signature is invalid')
}

export function createNavScanResultBridge(config = {}) {
  const baseUrl = String(config.registryUrl || '').replace(/\\/+$/, '')
  const scannerRef = String(config.scannerRef || '')
  const registrySecret = String(config.registryHmacSecret || '')
  const attestationSecret = String(config.attestationSecret || '')
  const fetchImpl = config.fetchImpl || globalThis.fetch
  if (!baseUrl || !scannerRef || !ID_RE.test(scannerRef) ||
      registrySecret.length < 32 || attestationSecret.length < 32 ||
      typeof fetchImpl !== 'function') fail('Registry URL, scanner identity, separate HMAC secrets and fetch transport are required')
  let parsed
  try { parsed = new URL(baseUrl) } catch { fail('Registry URL is invalid') }
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) {
    fail('Registry URL must use HTTPS outside localhost')
  }

  return Object.freeze({
    async recordCleanEvidence(receipt) {
      if (!receipt || receipt.encrypted !== true || receipt.scan_status !== 'CLEAN' ||
          !UUID_RE.test(String(receipt.vault_ref || '')) ||
          !ID_RE.test(String(receipt.entity_id || '')) ||
          !ID_RE.test(String(receipt.provider_id || '')) ||
          !/^[0-9a-f]{64}$/.test(String(receipt.sha256 || ''))) {
        fail('A successfully stored, encrypted and CLEAN evidence receipt is required')
      }
      verifyAttestation(receipt.scan_attestation, receipt, attestationSecret)
      const path = `/v1/providers/${encodeURIComponent(receipt.provider_id)}/evidence/${encodeURIComponent(receipt.vault_ref)}/scan-result`
      const body = JSON.stringify({
        entity_id: receipt.entity_id,
        sha256: receipt.sha256,
        status: 'CLEAN',
        scanner_ref: scannerRef,
        scanned_at: receipt.scan_attestation.scanned_at,
      })
      const timestamp = String(Math.floor(Date.now() / 1000))
      const nonce = randomUUID()
      const digest = createHash('sha256').update(body).digest('hex')
      const message = `${timestamp}.${nonce}.POST.${path}.${digest}`
      const signature = createHmac('sha256', registrySecret).update(message).digest('hex')
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-izakhono-client': 'scanner',
          'x-izakhono-timestamp': timestamp,
          'x-izakhono-nonce': nonce,
          'x-izakhono-signature': signature,
        },
        body,
      })
      if (!response.ok) fail(`NAV registry rejected the scan result (${response.status})`)
      return Object.freeze(await response.json())
    },
  })
}
