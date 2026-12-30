export interface HostProviderEnv {
  OWNED_RUNTIME_URL?: string;
  OWNED_RUNTIME_TOKEN?: string;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = any>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface D1Database { prepare(query: string): D1PreparedStatement; }

type OwnedDnsRecord = {
  type: 'A' | 'AAAA';
  name: string;
  content: string;
  ttl?: number;
  proxied?: boolean;
};

function validIpv4(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 4 || !parts.every(part => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)) return false;
  const [a,b,c] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && (b === 0 || (b === 2 && c === 0))) || (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return false;
  return true;
}
function validIpv6(value: string): boolean {
  try {
    const host = new URL('http://[' + value + ']/').hostname.slice(1, -1).toLowerCase();
    const first = Number.parseInt(host.split(':')[0] || '0', 16);
    return first >= 0x2000 && first <= 0x3fff &&
      !host.startsWith('2001:db8:') && !host.startsWith('2002:') && !host.startsWith('2001:0:');
  } catch { return false; }
}

/**
 * Persist a DNS change request into the IZAKHONO HOST ledger.
 * This does not claim public DNS publication: the EDGE authority agent must
 * render the zone, reload the authoritative nameservers and return evidence.
 */
export async function applyOwnedDns(
  domainId: string,
  domain: string,
  records: OwnedDnsRecord[],
  db: D1Database
) {
  const zone = await db.prepare('SELECT id, domain FROM host_domains WHERE id=? AND domain=?')
    .bind(domainId, domain).first<any>();
  if (!zone) throw new Error('Owned DNS zone does not match the HOST domain record');
  if (!Array.isArray(records) || records.length === 0) throw new Error('No owned DNS records were supplied');
  const results = [];
  for (const record of records) {
    if (!record || !['A','AAAA'].includes(record.type) ||
        !['@'].includes(record.name) ||
        (record.type === 'A' ? !validIpv4(record.content) : !validIpv6(record.content))) {
      throw new Error('Owned DNS record failed validation');
    }
    const ttl = record.ttl ?? 300;
    if (!Number.isInteger(ttl) || ttl < 30 || ttl > 86400) throw new Error('DNS TTL must be 30..86400 seconds');
    const existing = await db.prepare(
      'SELECT id FROM host_dns_records WHERE domain_id=? AND record_type=? AND name=?'
    ).bind(domainId, record.type, record.name).first<any>();
    const id = existing?.id || 'dns_' + crypto.randomUUID().replaceAll('-', '');
    if (existing) {
      await db.prepare(
        "UPDATE host_dns_records SET content=?,ttl=?,proxied=0,status='planned' WHERE id=?"
      ).bind(record.content, ttl, id).run();
    } else {
      await db.prepare(
        "INSERT INTO host_dns_records(id,domain_id,record_type,name,content,ttl,proxied,status) VALUES(?,?,?,?,?,?,0,'planned')"
      ).bind(id, domainId, record.type, record.name, record.content, ttl).run();
    }
    results.push({ id, type: record.type, name: record.name, content: record.content, ttl, status: 'planned' });
  }
  await db.prepare(
    "UPDATE host_domains SET dns_provider='izakhono-edge',dns_status='planned',updated_at=CURRENT_TIMESTAMP WHERE id=?"
  ).bind(domainId).run();
  return {
    provider: 'izakhono-edge-dns',
    status: 'planned',
    published: false,
    records: results,
    evidenceRequired: ['signed zone revision', 'ns1 and ns2 authoritative answers', 'independent public resolver verification']
  };
}

export async function provisionOwnedSite(input:{domain:string;source_ref?:string;site_id?:string},env:HostProviderEnv){
  if(!env.OWNED_RUNTIME_URL) throw new Error('OWNED_RUNTIME_URL is not configured');
  if(!env.OWNED_RUNTIME_TOKEN) throw new Error('OWNED_RUNTIME_TOKEN is not configured');
  const r=await fetch(new URL('/api/sites/provision',env.OWNED_RUNTIME_URL),{
    method:'POST',
    headers:{'content-type':'application/json','authorization':'Bearer '+env.OWNED_RUNTIME_TOKEN},
    body:JSON.stringify(input)
  });
  const data:any=await r.json().catch(()=>({}));
  if(!r.ok || data.ok===false) throw new Error('IZAKHONO runtime failed ('+r.status+'): '+JSON.stringify(data));
  return data;
}
