const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,159}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SHA256_RE = /^[0-9a-f]{64}$/

function requireId(value, label) {
  if (typeof value !== 'string' || !ID_RE.test(value)) throw new Error(label + ' is invalid')
}
function requireReceipt(receipt, input) {
  if (!receipt || receipt.encrypted !== true ||
      receipt.vault_ref !== input.vault_ref ||
      receipt.entity_id !== input.entity_id ||
      receipt.provider_id !== input.provider_id ||
      receipt.subject_ref !== input.subject_ref ||
      receipt.evidence_type !== input.evidence_type ||
      receipt.content_type !== input.content_type ||
      !SHA256_RE.test(String(receipt.sha256 || ''))) {
    throw new Error('Evidence vault returned an invalid or mismatched upload receipt')
  }
}

/**
 * Coordinates the trusted server-side evidence path:
 * validate scope -> encrypted vault upload (which invokes its scanner callback)
 * -> authenticated NAV scan-result bridge.
 *
 * This is an injected orchestration boundary, not a public upload HTTP route.
 */
export function createEvidenceUploadOrchestrator(config = {}) {
  const vault = config.vault
  const scanResultBridge = config.scanResultBridge
  if (!vault || typeof vault.putEvidence !== 'function' ||
      !scanResultBridge || typeof scanResultBridge.recordCleanEvidence !== 'function') {
    throw new Error('encrypted evidence vault and authenticated scan-result bridge are required')
  }
  return Object.freeze({
    async upload(input) {
      for (const key of ['entity_id', 'provider_id', 'subject_ref']) requireId(input?.[key], key)
      if (typeof input?.vault_ref !== 'string' || !UUID_RE.test(input.vault_ref)) {
        throw new Error('a pre-registered evidence vault UUID is required')
      }
      if (!(Buffer.isBuffer(input.bytes) || input.bytes instanceof Uint8Array) || input.bytes.length < 1) {
        throw new Error('evidence bytes are required')
      }
      const receipt = await vault.putEvidence(input)
      requireReceipt(receipt, input)

      if (receipt.scan_status === 'PENDING') {
        return Object.freeze({
          state: 'STORED_PENDING_SCAN',
          registry_recorded: false,
          vault_ref: receipt.vault_ref,
          sha256: receipt.sha256,
        })
      }
      if (receipt.scan_status !== 'CLEAN') {
        return Object.freeze({
          state: 'STORED_BLOCKED_SCAN',
          registry_recorded: false,
          vault_ref: receipt.vault_ref,
          sha256: receipt.sha256,
          reason: 'SCAN_NOT_CLEAN',
        })
      }
      if (!receipt.scan_attestation || receipt.scan_attestation.status !== 'CLEAN' ||
          receipt.scan_attestation.vault_ref !== receipt.vault_ref ||
          receipt.scan_attestation.sha256 !== receipt.sha256) {
        throw new Error('CLEAN evidence receipt lacks a matching scanner attestation')
      }

      try {
        const registryResult = await scanResultBridge.recordCleanEvidence(receipt)
        if (!registryResult || registryResult.scan_status !== 'CLEAN' ||
            registryResult.evidence_ref !== receipt.vault_ref) {
          return Object.freeze({
            state: 'STORED_PENDING_REGISTRY',
            registry_recorded: false,
            vault_ref: receipt.vault_ref,
            sha256: receipt.sha256,
            reason: 'REGISTRY_RECEIPT_MISMATCH',
          })
        }
        return Object.freeze({
          state: 'STORED_AND_REGISTERED_CLEAN',
          registry_recorded: true,
          vault_ref: receipt.vault_ref,
          sha256: receipt.sha256,
        })
      } catch {
        // The encrypted object exists, but NAV must keep the reference ineligible
        // until the authenticated scan result is reconciled successfully.
        return Object.freeze({
          state: 'STORED_PENDING_REGISTRY',
          registry_recorded: false,
          vault_ref: receipt.vault_ref,
          sha256: receipt.sha256,
          reason: 'REGISTRY_UNAVAILABLE_OR_REJECTED',
        })
      }
    },
  })
}
