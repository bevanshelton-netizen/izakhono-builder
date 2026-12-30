export interface HostProviderEnv {
  OWNED_RUNTIME_URL?: string;
  OWNED_RUNTIME_TOKEN?: string;
  IZAKHONO_DNS_AUTHORITY_DOMAIN?: string;
  DNS_AUTHORITY_URL?: string;
  EDGE_DNS_ADMIN_TOKEN?: string;
  FORTRESS_SIGNING_URL?: string;
  FORTRESS_SIGNING_API_TOKEN?: string;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = any>(): Promise<T | null>;
  all<T = any>(): Promise<{ results?: T[] }>;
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
  db: D1Database,
  env: HostProviderEnv = {}
) {
  const zone = await db.prepare('SELECT id, domain, customer_id FROM host_domains WHERE id=? AND domain=?')
    .bind(domainId, domain).first<any>();
  if (!zone) throw new Error('Owned DNS zone does not match the HOST domain record');
  if (!Array.isArray(records) || records.length === 0) throw new Error('No owned DNS records were supplied');
  const dnsZone = await db.prepare('SELECT id,primary_nameserver,secondary_nameserver FROM dns_zones WHERE zone_name=? AND customer_id=?')
    .bind(domain, zone.customer_id).first<any>();
  if (!dnsZone) throw new Error('HOST DNS Authority zone is missing; create the zone before applying records');
  const results = [];
  for (const record of records) {
    if (!record || !['A','AAAA'].includes(record.type) || record.name !== '@' ||
        (record.type === 'A' ? !validIpv4(record.content) : !validIpv6(record.content))) {
      throw new Error('Owned DNS record failed validation');
    }
    const ttl = record.ttl ?? 300;
    if (!Number.isInteger(ttl) || ttl < 30 || ttl > 86400) throw new Error('DNS TTL must be 30..86400 seconds');
    const existing = await db.prepare(
      'SELECT id FROM dns_records WHERE zone_id=? AND name=? AND type=? AND value=? AND priority IS NULL'
    ).bind(dnsZone.id, record.name, record.type, record.content).first<any>();
    const id = existing?.id || 'dnsrec_' + crypto.randomUUID().replaceAll('-', '');
    if (existing) {
      await db.prepare("UPDATE dns_records SET ttl=?,enabled=1,updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(ttl, id).run();
    } else {
      await db.prepare("INSERT INTO dns_records(id,zone_id,name,type,ttl,priority,value,proxied,enabled,created_at,updated_at) VALUES(?,?,?,?,?,NULL,?,0,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
        .bind(id, dnsZone.id, record.name, record.type, ttl, record.content).run();
    }
    const legacy = await db.prepare(
      'SELECT id FROM host_dns_records WHERE domain_id=? AND record_type=? AND name=?'
    ).bind(domainId, record.type, record.name).first<any>();
    const legacyId = legacy?.id || 'dns_' + crypto.randomUUID().replaceAll('-', '');
    if (legacy) {
      await db.prepare("UPDATE host_dns_records SET content=?,ttl=?,proxied=0,status='planned' WHERE id=?")
        .bind(record.content, ttl, legacyId).run();
    } else {
      await db.prepare("INSERT INTO host_dns_records(id,domain_id,record_type,name,content,ttl,proxied,status) VALUES(?,?,?,?,?,?,0,'planned')")
        .bind(legacyId, domainId, record.type, record.name, record.content, ttl).run();
    }
    results.push({ id, type: record.type, name: record.name, content: record.content, ttl, status: 'planned' });
  }
  await db.prepare("UPDATE dns_zones SET status='planned',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(dnsZone.id).run();
  await db.prepare(
    "UPDATE host_domains SET dns_provider='izakhono-host-dns-authority',dns_status='planned',updated_at=CURRENT_TIMESTAMP WHERE id=?"
  ).bind(domainId).run();
  return {
    provider: 'izakhono-host-dns-authority',
    zoneId: dnsZone.id,
    nameservers: [dnsZone.primary_nameserver, dnsZone.secondary_nameserver],
    status: 'planned',
    published: false,
    records: results,
    evidenceRequired: ['verified TXT ownership challenge', 'FORTRESS-signed zone revision', 'ns1 and ns2 authoritative answers', 'independent public resolver and parent-delegation verification']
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
