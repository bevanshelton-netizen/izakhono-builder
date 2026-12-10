import { createHash, createHmac, randomUUID } from 'node:crypto'

function signature(secret, timestamp, nonce, method, path, body) {
  const digest = createHash('sha256').update(body).digest('hex')
  const canonical = timestamp + '.' + nonce + '.' + method.toUpperCase() + '.' + path + '.' + digest
  return createHmac('sha256', secret).update(canonical).digest('hex')
}

/** Authenticated adapter for the private Control Station assignment registry. */
export function createNavAssignmentVerifier(config = {}) {
  const baseUrl = String(config.baseUrl || '').replace(/\/+$/, '')
  const secret = String(config.dispatchHmacSecret || '')
  const fetchImpl = config.fetchImpl || globalThis.fetch
  const now = config.now || (() => Date.now())
  const nonce = config.nonce || randomUUID
  const timeoutMs = config.timeoutMs ?? 5000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) {
    throw new Error('private registry assignment timeout must be an integer between 100 and 30000 milliseconds')
  }
  if (!baseUrl || secret.length < 32 || typeof fetchImpl !== 'function') {
    throw new Error('private registry base URL, dispatch HMAC secret and Fetch transport are required')
  }
  const parsed = new URL(baseUrl)
  if (parsed.protocol !== 'https:' && !['localhost','127.0.0.1','::1'].includes(parsed.hostname)) {
    throw new Error('private registry assignment endpoint must use HTTPS')
  }
  return Object.freeze({
    async verify(request) {
      const keys=['entity_id','provider_id','driver_ref','vehicle_ref','service_category']
      if (!request || keys.some(k=>typeof request[k]!=='string' || !request[k])) {
        throw new Error('complete assignment verification scope is required')
      }
      const path='/v1/assignments/verify'
      const body=Buffer.from(JSON.stringify(Object.fromEntries(keys.map(k=>[k,request[k]]))))
      const timestamp=String(Math.floor(now()/1000))
      const requestNonce=String(nonce())
      const sig=signature(secret,timestamp,requestNonce,'POST',path,body)
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), timeoutMs)
      let response
      try {
        response=await fetchImpl(baseUrl+path,{
        method:'POST',
        headers:{
          'content-type':'application/json',
          'X-IZAKHONO-Client':'dispatch',
          'X-IZAKHONO-Timestamp':timestamp,
          'X-IZAKHONO-Nonce':requestNonce,
          'X-IZAKHONO-Signature':sig,
        },
        body,
        cache:'no-store',
        signal: controller.signal,
        })
      } catch {
        throw new Error('private registry assignment request timed out or transport failed; dispatch held')
      } finally {
        clearTimeout(timeout)
      }
      if(!response.ok) throw new Error('private registry assignment verification unavailable ('+response.status+'); dispatch held')
      let result
      try { result=await response.json() } catch {
        throw new Error('private registry assignment response was invalid; dispatch held')
      }
      for(const key of keys) {
        if(result[key]!==request[key]) throw new Error('private registry assignment scope mismatch; dispatch held')
      }
      if(result.verified!==true || result.status!=='ACTIVE' || typeof result.assignment_id!=='string') {
        throw new Error('private registry assignment is not active and verified; dispatch held')
      }
      return result
    },
  })
}
