const MAX_URL_LENGTH = 2048;

export function validateReferenceUrl(raw) {
  try {
    const input = String(raw ?? '').trim();
    if (!input || input.length > MAX_URL_LENGTH) return null;

    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (url.port && url.port !== '443') return null;

    const host = url.hostname.toLowerCase();
    // MVP accepts public DNS hostnames only. Reject IP literals and single-label
    // hosts here; the eventual capture worker must still enforce DNS/egress
    // policy after resolution and on every redirect to prevent SSRF/rebinding.
    if (host.startsWith('[') || host.endsWith(']')) return null;
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) return null;
    if (!host.includes('.') || host.endsWith('.') || host.length > 253) return null;
    if (host === 'localhost' || host.endsWith('.localhost') ||
        host.endsWith('.local') || host.endsWith('.internal')) return null;
    if (!/^[a-z0-9.-]+$/.test(host)) return null;
    if (host.split('.').some(label => !label || label.length > 63 ||
        label.startsWith('-') || label.endsWith('-'))) return null;

    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}
