const ALLOWED_METHODS = new Set(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']);
const SENSITIVE_PATHS = [
  '/.git', '/.env', '/wp-admin', '/wp-login.php', '/phpmyadmin',
  '/pma', '/server-status', '/actuator/env', '/vendor/phpunit'
];
const INJECTION_MARKERS = [
  '<script', 'javascript:', 'union select', 'information_schema',
  'sleep(', 'benchmark(', 'or 1=1', 'drop table', '${jndi:',
  '%3cscript', '%3c%2fscript'
];

export function inspectRequest({ method = 'GET', url = '/', headers = {} } = {}) {
  const verb = String(method).toUpperCase();
  if (!ALLOWED_METHODS.has(verb)) return { allowed: false, ruleId: 'EDGE-HTTP-001' };
  if (typeof url !== 'string' || url.length > 8192) return { allowed: false, ruleId: 'EDGE-HTTP-002' };
  let parsed;
  try { parsed = new URL(url, 'http://edge.invalid'); }
  catch { return { allowed: false, ruleId: 'EDGE-HTTP-003' }; }
  let path;
  let query;
  try {
    path = decodeURIComponent(parsed.pathname).toLowerCase();
    query = decodeURIComponent(parsed.search).toLowerCase();
  } catch { return { allowed: false, ruleId: 'EDGE-HTTP-004' }; }
  if (path.includes('\\') || path.includes('\0') || /[\x00-\x1f\x7f]/.test(path) ||
      path.split('/').some(segment => segment === '.' || segment === '..')) {
    return { allowed: false, ruleId: 'EDGE-PATH-001' };
  }
  if (SENSITIVE_PATHS.some(prefix => path === prefix || path.startsWith(prefix + '/') || path.startsWith(prefix + '.'))) {
    return { allowed: false, ruleId: 'EDGE-RECON-001' };
  }
  if (INJECTION_MARKERS.some(marker => query.includes(marker))) {
    return { allowed: false, ruleId: 'EDGE-INJECT-001' };
  }
  const headerEntries = Object.entries(headers || {});
  if (headerEntries.length > 100) return { allowed: false, ruleId: 'EDGE-HTTP-005' };
  const headerBytes = headerEntries.reduce((sum, [key, value]) => sum + Buffer.byteLength(key) + Buffer.byteLength(Array.isArray(value) ? value.join(',') : String(value ?? '')), 0);
  if (headerBytes > 32_768) return { allowed: false, ruleId: 'EDGE-HTTP-006' };
  return { allowed: true, ruleId: null };
}
