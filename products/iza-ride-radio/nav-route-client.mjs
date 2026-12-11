const PROFILES = new Set(['driving','walking','cycling','truck'])

function point(value, label) {
  const lat = Number(value?.lat), lng = Number(value?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error(label + ' coordinates are invalid')
  }
  return { lat, lng }
}

/** Client for the owned IZAKHONO NAV route contract. No fallback provider is used. */
export function createNavRouteClient(config = {}) {
  const baseUrl = String(config.baseUrl || '').replace(/\/+$/, '')
  const fetchImpl = config.fetchImpl || globalThis.fetch
  const timeoutMs = config.timeoutMs ?? 8000
  if (!baseUrl || typeof fetchImpl !== 'function') throw new Error('NAV base URL and fetch transport are required')
  const parsed = new URL(baseUrl)
  if (parsed.protocol !== 'https:' && !['localhost','127.0.0.1','::1'].includes(parsed.hostname)) {
    throw new Error('NAV route endpoint must use HTTPS')
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) throw new Error('NAV timeout is invalid')
  return Object.freeze({
    async route({ start, end, profile = 'driving' }) {
      const from = point(start, 'Start'), to = point(end, 'Destination')
      if (!PROFILES.has(profile)) throw new Error('NAV route profile is invalid')
      const url = new URL(baseUrl + '/v1/route')
      url.searchParams.set('start', from.lng + ',' + from.lat)
      url.searchParams.set('end', to.lng + ',' + to.lat)
      url.searchParams.set('profile', profile)
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), timeoutMs)
      let response
      try {
        response = await fetchImpl(url, { method:'GET', headers:{ accept:'application/json' }, cache:'no-store', signal:controller.signal })
      } catch {
        throw new Error('IZAKHONO NAV is unavailable; navigation route not confirmed')
      } finally {
        clearTimeout(timeout)
      }
      if (!response.ok) throw new Error('IZAKHONO NAV route unavailable (' + response.status + ')')
      let result
      try { result = await response.json() } catch { throw new Error('IZAKHONO NAV returned an invalid route response') }
      if (result.ok !== true || !result.geometry || result.geometry.type !== 'LineString' ||
          !Array.isArray(result.geometry.coordinates) || result.geometry.coordinates.length < 2 ||
          !Number.isFinite(result.distance) || !Number.isFinite(result.duration) || !Array.isArray(result.legs)) {
        throw new Error('IZAKHONO NAV route response is incomplete')
      }
      return Object.freeze(result)
    },
  })
}
