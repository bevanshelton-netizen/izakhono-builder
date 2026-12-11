import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

const BUCKET = 'iza-ride-evidence'
const PREFIX = Buffer.from('IZAEV1')
const MAX_BYTES = 8 * 1024 * 1024
const MIME_SIGNATURES = new Map([
  ['application/pdf', bytes => bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))],
  ['image/jpeg', bytes => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff],
  ['image/png', bytes => bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))],
])
const TYPES = new Set([
  'identity', 'driving_licence', 'professional_authorisation', 'vehicle_licence',
  'roadworthy', 'insurance', 'operating_authority', 'inspection',
  'company_registration', 'ownership_authority', 'background_check', 'other',
])
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,159}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function fail(message) { throw new Error(message) }
function sha256(value) { return createHash('sha256').update(value).digest('hex') }
function validateId(value, name) {
  if (typeof value !== 'string' || !ID_RE.test(value)) fail(`${name} is invalid`)
  return value
}
function validateScope(input) {
  const entityId = validateId(input.entity_id, 'entity_id')
  const providerId = validateId(input.provider_id, 'provider_id')
  const subjectRef = validateId(input.subject_ref, 'subject_ref')
  if (!TYPES.has(input.evidence_type)) fail('evidence_type is unsupported')
  if (!MIME_SIGNATURES.has(input.content_type)) fail('content_type is unsupported')
  return { entityId, providerId, subjectRef, evidenceType: input.evidence_type, contentType: input.content_type }
}
function associatedData(project, scope, vaultRef) {
  return Buffer.from(['iza-evidence-v1', project, scope.entityId, scope.providerId,
    scope.subjectRef, scope.evidenceType, scope.contentType, vaultRef].join('|'))
}
function encrypt(bytes, key, aad) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad)
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()])
  return Buffer.concat([PREFIX, iv, cipher.getAuthTag(), ciphertext])
}
function decrypt(envelope, key, aad) {
  if (envelope.length < PREFIX.length + 12 + 16 + 1 || !envelope.subarray(0, PREFIX.length).equals(PREFIX)) {
    fail('Evidence envelope is invalid')
  }
  const iv = envelope.subarray(PREFIX.length, PREFIX.length + 12)
  const tag = envelope.subarray(PREFIX.length + 12, PREFIX.length + 28)
  const ciphertext = envelope.subarray(PREFIX.length + 28)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

export function createCoreEvidenceVault(config = {}) {
  const baseUrl = String(config.baseUrl || '').replace(/\/+$/, '')
  const project = String(config.project || 'iza-ride')
  const projectKey = String(config.projectKey || '')
  const email = String(config.serviceEmail || '')
  const password = String(config.servicePassword || '')
  const fetchImpl = config.fetchImpl || globalThis.fetch
  const keyText = String(config.encryptionKey || '')
  const key = Buffer.from(keyText, 'base64url')
  const scannerSecret = String(config.scanAttestationSecret || '')
  const scanEvidence = config.scanEvidence
  if (!baseUrl || !projectKey || !email || password.length < 10 || key.length !== 32 || scannerSecret.length < 32) {
    fail('Core URL, project key, service credentials, a 32-byte encryption key and scanner attestation secret are required')
  }
  let parsed
  try { parsed = new URL(baseUrl) } catch { fail('Core URL is invalid') }
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) {
    fail('Core URL must use HTTPS outside localhost')
  }
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(project)) fail('Core project identifier is invalid')
  if (typeof fetchImpl !== 'function') fail('A Fetch-compatible transport is required')

  let session = null
  let authFlight = null
  async function authenticate(forceRefresh = false) {
    if (!forceRefresh && session && session.expiresAt > Date.now() + 30000) return session
    if (authFlight) return authFlight
    authFlight = (async () => {
      let response, data
      if (session?.refreshToken) {
        response = await fetchImpl(`${baseUrl}/v1/auth/${encodeURIComponent(project)}/refresh`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-project-key': projectKey },
          body: JSON.stringify({ refresh_token: session.refreshToken }),
        })
        if (response.ok) {
          data = await response.json()
          session = { accessToken: data.access_token, refreshToken: data.refresh_token,
            expiresAt: Date.now() + Number(data.expires_in || 900) * 1000 }
          return session
        }
        session = null
      }
      response = await fetchImpl(`${baseUrl}/v1/auth/${encodeURIComponent(project)}/signin`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-project-key': projectKey },
        body: JSON.stringify({ email, password }),
      })
      if (!response.ok) fail(`Core service-account authentication failed (${response.status})`)
      data = await response.json()
      if (!data.access_token || !data.refresh_token) fail('Core returned an incomplete service session')
      session = { accessToken: data.access_token, refreshToken: data.refresh_token,
        expiresAt: Date.now() + Number(data.expires_in || 900) * 1000 }
      return session
    })()
    try { return await authFlight } finally { authFlight = null }
  }
  async function coreRequest(path, options = {}, retried = false) {
    const current = await authenticate()
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...options,
      headers: { ...(options.headers || {}), authorization: `Bearer ${current.accessToken}`, 'x-project-key': projectKey },
    })
    if (response.status === 401 && !retried) {
      await authenticate(true)
      return coreRequest(path, options, true)
    }
    return response
  }
  function objectPath(vaultRef, scope) {
    if (typeof vaultRef !== 'string' || !UUID_RE.test(vaultRef)) fail('vault_ref is invalid')
    const scopeHash = sha256(associatedData(project, scope, vaultRef)).slice(0, 24)
    return `/v1/storage/${encodeURIComponent(project)}/${BUCKET}/provider-evidence/${scopeHash}/${vaultRef}.bin`
  }
  function verifyScanAttestation(attestation, vaultRef, expectedSha) {
    if (!attestation || attestation.vault_ref !== vaultRef || attestation.sha256 !== expectedSha || attestation.status !== 'CLEAN' || typeof attestation.scanned_at !== 'string' || typeof attestation.signature !== 'string') fail('A valid malware-scan attestation is required before evidence retrieval')
    const scannedAt = Date.parse(attestation.scanned_at)
    if (!Number.isFinite(scannedAt) || scannedAt > Date.now() + 300000 || Date.now() - scannedAt > 24 * 60 * 60 * 1000) fail('Malware-scan attestation is expired or invalid')
    const message = [attestation.vault_ref, attestation.sha256, attestation.status, attestation.scanned_at].join('|')
    const expected = createHmac('sha256', scannerSecret).update(message).digest()
    let supplied
    try { supplied = Buffer.from(attestation.signature, 'hex') } catch { fail('Malware-scan attestation signature is invalid') }
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) fail('Malware-scan attestation signature is invalid')
  }

  return Object.freeze({
    async putEvidence(input) {
      const scope = validateScope(input)
      const bytes = Buffer.from(input.bytes || [])
      if (!bytes.length || bytes.length > MAX_BYTES) fail('Evidence size must be between 1 byte and 8 MiB')
      if (!MIME_SIGNATURES.get(scope.contentType)(bytes)) fail('Evidence file signature does not match its declared content type')
      const vaultRef = input.vault_ref === undefined ? randomUUID() : input.vault_ref
      if (typeof vaultRef !== 'string' || !UUID_RE.test(vaultRef)) fail('vault_ref must be a valid UUID')
      const digest = sha256(bytes)
      let scanAttestation = null
      if (typeof scanEvidence === 'function') {
        scanAttestation = await scanEvidence({
          vault_ref: vaultRef, sha256: digest, bytes,
          entity_id: scope.entityId, provider_id: scope.providerId,
          subject_ref: scope.subjectRef, evidence_type: scope.evidenceType,
          content_type: scope.contentType,
        })
        verifyScanAttestation(scanAttestation, vaultRef, digest)
      }
      const envelope = encrypt(bytes, key, associatedData(project, scope, vaultRef))
      const response = await coreRequest(objectPath(vaultRef, scope), {
        method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: envelope,
      })
      if (!response.ok) fail(`Core evidence storage rejected the upload (${response.status})`)
      return Object.freeze({ vault_ref: vaultRef, entity_id: scope.entityId,
        provider_id: scope.providerId, subject_ref: scope.subjectRef,
        evidence_type: scope.evidenceType, content_type: scope.contentType,
        byte_size: bytes.length, sha256: digest, encrypted: true,
        encryption: 'AES-256-GCM', scan_status: scanAttestation ? 'CLEAN' : 'PENDING',
        ...(scanAttestation ? { scan_attestation: scanAttestation } : {}) })
    },
    async getEvidence(input) {
      const scope = validateScope(input)
      const vaultRef = input.vault_ref
      verifyScanAttestation(input.scan_attestation, vaultRef, input.sha256)
      const response = await coreRequest(objectPath(vaultRef, scope), { method: 'GET' })
      if (!response.ok) fail(`Core evidence retrieval failed (${response.status})`)
      const envelope = Buffer.from(await response.arrayBuffer())
      const bytes = decrypt(envelope, key, associatedData(project, scope, vaultRef))
      if (!bytes.length || bytes.length > MAX_BYTES || !MIME_SIGNATURES.get(scope.contentType)(bytes) || sha256(bytes) !== input.sha256) {
        fail('Decrypted evidence failed integrity checks')
      }
      return Object.freeze({ bytes, content_type: scope.contentType, byte_size: bytes.length, sha256: sha256(bytes) })
    },
    async deleteEvidence(input) {
      const scope = validateScope(input)
      const vaultRef = input.vault_ref
      const response = await coreRequest(objectPath(vaultRef, scope), { method: 'DELETE' })
      if (!response.ok) fail(`Core evidence deletion failed (${response.status})`)
      return { deleted: true, vault_ref: vaultRef }
    },
  })
}
