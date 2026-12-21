export function trustedServiceBase(raw) {
  const value = String(raw || '').trim().replace(/\/+$/, '');
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return value;
    if (url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    if (['localhost','127.0.0.1','::1','host.docker.internal'].includes(host)) return value;
    if (host.endsWith('.internal') || host.endsWith('.local') || !host.includes('.')) return value;
    const parts = host.split('.').map(Number);
    if (parts.length === 4 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
      if (parts[0] === 10 || parts[0] === 127 || (parts[0] === 192 && parts[1] === 168) ||
          (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 169 && parts[1] === 254)) return value;
    }
    return null;
  } catch { return null; }
}
