import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { createHash, createHmac } from 'node:crypto'
import { createClamAvEvidenceScanner } from './clamav-evidence-scanner.mjs'

const bytes = Buffer.from('%PDF-1.7\\nscanner test fixture')
const vaultRef = '123e4567-e89b-42d3-a456-426614174000'
const secret = 'scanner-attestation-test-secret-0123456789'
const sha256 = createHash('sha256').update(bytes).digest('hex')

async function daemon(reply, options = {}) {
  const server = createServer(socket => {
    let input = Buffer.alloc(0)
    socket.on('data', chunk => {
      input = Buffer.concat([input, chunk])
      if (options.neverReply) return
      if (input.length >= bytes.length + 8) {
        socket.write(reply)
      }
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { server, port: server.address().port,
    close: () => new Promise(resolve => server.close(resolve)) }
}

test('scanner returns a signed CLEAN attestation for ClamAV OK', async () => {
  const d = await daemon('stream: OK\\0')
  try {
    const scan = createClamAvEvidenceScanner({ port: d.port, attestationSecret: secret })
    const result = await scan({ bytes, vault_ref: vaultRef, sha256 })
    assert.equal(result.status, 'CLEAN')
    assert.equal(result.sha256, sha256)
    const expected = createHmac('sha256', secret)
      .update([vaultRef, sha256, 'CLEAN', result.scanned_at].join('|')).digest('hex')
    assert.equal(result.signature, expected)
  } finally { await d.close() }
})

test('scanner returns INFECTED rather than treating FOUND as clean', async () => {
  const d = await daemon('stream: Eicar-Test-Signature FOUND\\0')
  try {
    const scan = createClamAvEvidenceScanner({ port: d.port, attestationSecret: secret })
    const result = await scan({ bytes, vault_ref: vaultRef, sha256 })
    assert.equal(result.status, 'INFECTED')
  } finally { await d.close() }
})

test('scanner fails closed on timeout', async () => {
  const d = await daemon('', { neverReply: true })
  try {
    const scan = createClamAvEvidenceScanner({ port: d.port, timeoutMs: 1000, attestationSecret: secret })
    await assert.rejects(scan({ bytes, vault_ref: vaultRef, sha256 }), /timed out/)
  } finally { await d.close() }
})

test('scanner rejects non-loopback daemon hosts', () => {
  assert.throws(() => createClamAvEvidenceScanner({
    host: 'scanner.internal', attestationSecret: secret,
  }), /loopback/)
})

test('scanner rejects digest mismatch and invalid references', async () => {
  const scan = createClamAvEvidenceScanner({ attestationSecret: secret })
  await assert.rejects(scan({ bytes, vault_ref: vaultRef, sha256: '0'.repeat(64) }), /digest/)
  await assert.rejects(scan({ bytes, vault_ref: '../escape', sha256 }), /UUID/)
})

test('scanner requires a dedicated sufficiently strong secret', () => {
  assert.throws(() => createClamAvEvidenceScanner({ attestationSecret: 'short' }), /at least 32/)
})
