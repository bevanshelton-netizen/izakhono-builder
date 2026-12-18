const PROFILES = new Set(['driving','walking','cycling','truck'])

function point(value, label) {
  const lat = Number(value?.lat), lng = Number(value?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error(label + ' coordinates are invalid')
  }
  return { lat, lng }
}

function validGeometry(geometry) {
  return geometry?.type === 'LineString' &&
    Array.isArray(geometry.coordinates) &&
    geometry.coordinates.length >= 2 &&
    geometry.coordinates.every(pair =>
      Array.isArray(pair) && pair.length >= 2 &&
      Number.isFinite(pair[0]) && Number.isFinite(pair[1]) &&
      pair[0] >= -180 && pair[0] <= 180 &&
      pair[1] >= -90 && pair[1] <= 90
    )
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
      let response, result
      try {
        response = await fetchImpl(url, {
          method:'GET',
          headers:{ accept:'application/json' },
          cache:'no-store',
          signal:controller.signal,
        })
        if (!response.ok) throw new Error('IZAKHONO NAV route unavailable (' + response.status + ')')
        try {
          result = await response.json()
        } catch (error) {
          if (controller.signal.aborted || error?.name === 'AbortError') {
            throw new Error('IZAKHONO NAV is unavailable; navigation route not confirmed')
          }
          throw new Error('IZAKHONO NAV returned an invalid route response')
        }
      } catch (error) {
        if (error?.message?.startsWith('IZAKHONO NAV route unavailable') ||
            error?.message === 'IZAKHONO NAV returned an invalid route response') throw error
        throw new Error('IZAKHONO NAV is unavailable; navigation route not confirmed')
      } finally {
        clearTimeout(timeout)
      }
      if (result.error || !validGeometry(result.geometry) ||
          !Number.isFinite(result.distance) || result.distance < 0 ||
          !Number.isFinite(result.duration) || result.duration < 0 ||
          !Array.isArray(result.legs) || result.legs.length === 0) {
        throw new Error('IZAKHONO NAV route response is incomplete')
      }
      return Object.freeze(result)
    },
  })
}
