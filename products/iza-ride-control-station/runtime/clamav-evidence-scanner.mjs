import { createHash, createHmac } from 'node:crypto'
import net from 'node:net'

const MAX_BYTES = 8 * 1024 * 1024
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])

function fail(message) { throw new Error(message) }
function digest(bytes) { return createHash('sha256').update(bytes).digest('hex') }
function signedAttestation(secret, vaultRef, sha256, status, scannedAt) {
  const message = [vaultRef, sha256, status, scannedAt].join('|')
  return {
    vault_ref: vaultRef, sha256, status, scanned_at: scannedAt,
    signature: createHmac('sha256', secret).update(message).digest('hex'),
  }
}

/**
 * ClamAV clamd INSTREAM adapter for createCoreEvidenceVault({ scanEvidence }).
 * It connects only to loopback; the daemon is a separately provisioned service.
 * Any timeout, protocol error, unavailable daemon or unknown response fails closed.
 */
export function createClamAvEvidenceScanner(config = {}) {
  const host = String(config.host || '127.0.0.1')
  const port = Number(config.port || 3310)
  const timeoutMs = Number(config.timeoutMs || 15000)
  const secret = String(config.attestationSecret || '')
  if (!LOOPBACK.has(host)) fail('ClamAV daemon must be bound to loopback; remote scanner hosts are not supported')
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('ClamAV daemon port is invalid')
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) fail('ClamAV timeout must be between 1 and 60 seconds')
  if (secret.length < 32) fail('A dedicated scanner attestation secret of at least 32 characters is required')

  return async function scanEvidence(input) {
    const bytes = Buffer.from(input?.bytes || [])
    const vaultRef = input?.vault_ref
    if (!UUID_RE.test(String(vaultRef || ''))) fail('Evidence vault reference must be a UUID')
    if (!bytes.length || bytes.length > MAX_BYTES) fail('Evidence must be between 1 byte and 8 MiB')
    const sha256 = digest(bytes)
    if (input.sha256 && input.sha256 !== sha256) fail('Evidence digest does not match scanner input')
    const chunks = []
    let responseText = ''
    let settled = false

    await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host, port })
      const timer = setTimeout(() => finish(new Error('ClamAV scan timed out')), timeoutMs)
      function finish(error) {
        if (settled) return
        settled = true
        clearTimeout(timer)
        socket.destroy()
        if (error) reject(error)
        else resolve()
      }
      socket.setTimeout(timeoutMs, () => finish(new Error('ClamAV socket timed out')))
      socket.once('error', error => finish(new Error(`ClamAV daemon unavailable: ${error.message}`)))
      socket.once('connect', () => {
        socket.write(Buffer.from('zINSTREAM\\0', 'binary'))
        for (let offset = 0; offset < bytes.length; offset += 64 * 1024) {
          const part = bytes.subarray(offset, Math.min(offset + 64 * 1024, bytes.length))
          const length = Buffer.alloc(4)
          length.writeUInt32BE(part.length)
          socket.write(length)
          socket.write(part)
        }
        socket.write(Buffer.alloc(4))
      })
      socket.on('data', part => {
        responseText += part.toString('utf8')
        if (responseText.length > 4096) return finish(new Error('ClamAV response exceeded the protocol limit'))
        if (responseText.includes('\\0') || responseText.includes('\\n')) {
          const result = responseText.trim().replace(/\\0$/, '')
          if (result.endsWith(': OK')) {
            chunks.push('CLEAN')
            finish()
          } else if (result.includes(' FOUND')) {
            chunks.push('INFECTED')
            finish()
          } else {
            finish(new Error('ClamAV returned an unknown scan result'))
          }
        }
      })
    })

    const status = chunks[0]
    return signedAttestation(secret, vaultRef, sha256, status,
      new Date().toISOString())
  }
}
