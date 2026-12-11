import { createHash, createHmac, randomUUID } from 'node:crypto'

function fail(message) { throw new Error(message) }
function canonicalSignature(secret, timestamp, nonce, method, path, body) {
  const digest = createHash('sha256').update(body).digest('hex')
  const message = `${timestamp}.${nonce}.${method.toUpperCase()}.${path}.${digest}`
  return createHmac('sha256', secret).update(message).digest('hex')
}

/**
 * Performs a fresh NAV registry eligibility check for every dispatch attempt.
 * No cache, fallback allow, or caller-supplied eligibility assertion is accepted.
 */
export function createNavDispatchGate(config = {}) {
  const baseUrl = String(config.baseUrl || '').replace(/\/+$/, '')
  const secret = String(config.dispatchHmacSecret || '')
  const fetchImpl = config.fetchImpl || globalThis.fetch
  const now = config.now || (() => Date.now())
  const nonce = config.nonce || randomUUID
  const timeoutMs = config.timeoutMs ?? 5000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) {
    fail('NAV request timeout must be an integer between 100 and 30000 milliseconds')
  }
  if (!baseUrl || secret.length < 32 || typeof fetchImpl !== 'function') {
    fail('NAV base URL, dispatch HMAC secret and Fetch transport are required')
  }
  const parsed = new URL(baseUrl)
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) {
    fail('NAV dispatch endpoint must use HTTPS')
  }
  return Object.freeze({
    async check({ entity_id, provider_id, service_category }) {
      if (typeof entity_id !== 'string' || !/^[A-Za-z0-9._:-]{1,160}$/.test(entity_id) ||
          typeof provider_id !== 'string' || !/^[A-Za-z0-9._:-]{8,160}$/.test(provider_id) ||
          !['standard','executive','shared','access','airport','business'].includes(service_category)) {
        fail('Valid entity_id and provider_id are required')
      }
      const path = `/v1/providers/${encodeURIComponent(provider_id)}/eligibility`
      const body = Buffer.from(JSON.stringify({ entity_id, service_category }))
      const timestamp = String(Math.floor(now() / 1000))
      const requestNonce = String(nonce())
      const signature = canonicalSignature(secret, timestamp, requestNonce, 'POST', path, body)
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), timeoutMs)
      let response
      try {
        response = await fetchImpl(baseUrl + path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'X-IZAKHONO-Client': 'dispatch',
            'X-IZAKHONO-Timestamp': timestamp,
            'X-IZAKHONO-Nonce': requestNonce,
            'X-IZAKHONO-Signature': signature,
          },
          body,
          cache: 'no-store',
          signal: controller.signal,
        })
      } catch {
        fail('NAV eligibility request timed out or transport failed; dispatch held')
      } finally {
        clearTimeout(timeout)
      }
      if (!response.ok) fail(`NAV eligibility check unavailable (${response.status}); dispatch held`)
      let result
      try {
        result = await response.json()
      } catch {
        fail('NAV eligibility response was invalid; dispatch held')
      }
      if (result.eligible !== true || result.decision !== 'ELIGIBLE' ||
          result.provider_status !== 'ACTIVE' || !Array.isArray(result.reasons) || result.reasons.length !== 0) {
        fail('NAV provider is not currently dispatch-eligible; dispatch held')
      }
      return Object.freeze({
        eligible: true,
        entity_id,
        provider_id,
        policy_version: result.policy_version,
        checked_at: new Date(now()).toISOString(),
        source: 'NAV_LIVE_CHECK',
      })
    },
  })
}
