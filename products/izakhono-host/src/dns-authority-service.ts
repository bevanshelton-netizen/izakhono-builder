import { defaultAuthoritativeNameservers, normalizeZoneName, nextSerial, validateDnsRecord, type DnsRecord } from './dns';

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = any>(): Promise<T | null>;
  all<T = any>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}
interface D1Database { prepare(query: string): D1PreparedStatement; }
export interface DnsAuthorityEnv {
  IZAKHONO_DNS_AUTHORITY_DOMAIN?: string;
  DNS_AUTHORITY_URL?: string;
  EDGE_DNS_ADMIN_TOKEN?: string;
  FORTRESS_SIGNING_URL?: string;
  FORTRESS_SIGNING_API_TOKEN?: string;
}

function id(prefix:string){return prefix+'_'+crypto.randomUUID().replaceAll('-','');}
function hex(bytes:ArrayBuffer){return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
async function sha256(value:string){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));}
function clean(value:unknown,max=500){return typeof value==='string'?value.trim().slice(0,max):'';}
async function audit(db:D1Database,zoneId:string,action:string,details:unknown){
  await db.prepare('INSERT INTO dns_audit_events(id,zone_id,action,actor,details_json,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)')
    .bind(id('dns_evt'),zoneId,action,'owner',JSON.stringify(details).slice(0,12000)).run();
}

export async function ensureDnsZone(db:D1Database,customerId:string,domainInput:string,authorityDomain=''){
  const zoneName=normalizeZoneName(domainInput);
  let nameservers:[string,string];
  try{nameservers=defaultAuthoritativeNameservers(zoneName,authorityDomain);}
  catch{nameservers=['ns1.dns.izakhono.invalid','ns2.dns.izakhono.invalid'];}
  const existing=await db.prepare('SELECT * FROM dns_zones WHERE zone_name=?').bind(zoneName).first<any>();
  if(existing){
    if(existing.customer_id!==customerId)throw new Error('DNS zone is already owned by another HOST customer');
    if(!nameservers[0].endsWith('.invalid')&&String(existing.primary_nameserver).endsWith('.invalid')){
      await db.prepare('UPDATE dns_zones SET primary_nameserver=?,secondary_nameserver=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
        .bind(nameservers[0],nameservers[1],existing.id).run();
      await db.prepare('UPDATE dns_delegations SET verified=0,address=NULL WHERE zone_id=?').bind(existing.id).run();
      await db.prepare('DELETE FROM dns_delegations WHERE zone_id=?').bind(existing.id).run();
      await db.prepare('INSERT INTO dns_delegations(id,zone_id,nameserver,role,verified) VALUES(?,?,?,?,0),(?,?,?,?,0)')
        .bind(id('deleg'),existing.id,nameservers[0],'primary',id('deleg'),existing.id,nameservers[1],'secondary').run();
    }
    return existing;
  }
  const zoneId=id('zone'),serial=nextSerial(0);
  await db.prepare('INSERT INTO dns_zones(id,customer_id,zone_name,status,serial,primary_nameserver,secondary_nameserver,created_at,updated_at) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)')
    .bind(zoneId,customerId,zoneName,'planned',serial,nameservers[0],nameservers[1]).run();
  await db.prepare('INSERT INTO dns_delegations(id,zone_id,nameserver,role,verified) VALUES(?,?,?,?,0),(?,?,?,?,0)')
    .bind(id('deleg'),zoneId,nameservers[0],'primary',id('deleg'),zoneId,nameservers[1],'secondary').run();
  await audit(db,zoneId,'zone.created',{zoneName,nameservers,authorityConfigured:!nameservers[0].endsWith('.invalid')});
  return {id:zoneId,customer_id:customerId,zone_name:zoneName,status:'planned',serial,primary_nameserver:nameservers[0],secondary_nameserver:nameservers[1]};
}

export async function createDnsOwnershipChallenge(db:D1Database,zoneId:string){
  const zone=await db.prepare('SELECT id,zone_name,status,customer_id FROM dns_zones WHERE id=?').bind(zoneId).first<any>();
  if(!zone||!['planned','active'].includes(zone.status))throw new Error('DNS zone is not available for ownership verification');
  await db.prepare("UPDATE dns_ownership_challenges SET status='expired' WHERE zone_id=? AND status='pending'").bind(zoneId).run();
  const token=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
  const recordName='_izakhono-verification.'+zone.zone_name;
  const recordValue='izakhono-verification='+token;
  const challengeId=id('dns_challenge');
  const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString();
  await db.prepare('INSERT INTO dns_ownership_challenges(id,zone_id,record_name,record_value,token_hash,status,expires_at) VALUES(?,?,?,?,?,\'pending\',?)')
    .bind(challengeId,zoneId,recordName,recordValue,await sha256(token),expiresAt).run();
  await audit(db,zoneId,'ownership.challenge.created',{challengeId,recordName,expiresAt});
  return {challengeId,recordName,recordType:'TXT',recordValue,expiresAt,instructions:'Add this exact TXT record at your current DNS provider. Do not replace existing records.'};
}

export async function verifyDnsOwnershipChallenge(db:D1Database,env:DnsAuthorityEnv,zoneId:string,challengeId:string){
  if(!env.DNS_AUTHORITY_URL||!env.EDGE_DNS_ADMIN_TOKEN)throw new Error('Private DNS authority verification endpoint is not configured');
  const challenge=await db.prepare("SELECT * FROM dns_ownership_challenges WHERE id=? AND zone_id=? AND status='pending'")
    .bind(challengeId,zoneId).first<any>();
  if(!challenge)throw new Error('Pending DNS ownership challenge not found');
  if(Date.parse(challenge.expires_at)<=Date.now()){
    await db.prepare("UPDATE dns_ownership_challenges SET status='expired' WHERE id=?").bind(challengeId).run();
    throw new Error('DNS ownership challenge has expired');
  }
  const response=await fetch(new URL('/v1/zones/verify-ownership',env.DNS_AUTHORITY_URL),{
    method:'POST',headers:{authorization:'Bearer '+env.EDGE_DNS_ADMIN_TOKEN,'content-type':'application/json'},
    body:JSON.stringify({recordName:challenge.record_name,expectedValue:challenge.record_value})
  });
  const result:any=await response.json().catch(()=>({}));
  if(!response.ok||result.ok!==true)throw new Error('DNS authority verification failed ('+response.status+')');
  if(result.verified!==true){
    await audit(db,zoneId,'ownership.challenge.pending',{challengeId,resolvers:result.resolvers||[]});
    return {verified:false,challengeId,resolvers:result.resolvers||[],reason:'TXT record is not visible from every independent resolver yet'};
  }
  const verifiedAt=new Date().toISOString();
  await db.prepare("UPDATE dns_ownership_challenges SET status='verified',verified_at=? WHERE id=?")
    .bind(verifiedAt,challengeId).run();
  await db.prepare('UPDATE dns_zones SET ownership_verified_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
    .bind(verifiedAt,zoneId).run();
  await db.prepare("UPDATE host_domains SET verification_status='verified',updated_at=CURRENT_TIMESTAMP WHERE domain=(SELECT zone_name FROM dns_zones WHERE id=?)")
    .bind(zoneId).run();
  await audit(db,zoneId,'ownership.challenge.verified',{challengeId,verifiedAt,resolvers:result.resolvers||[]});
  return {verified:true,challengeId,verifiedAt,resolvers:result.resolvers||[]};
}

async function signZoneWithFortress(env:DnsAuthorityEnv,zone:unknown){
  if(!env.FORTRESS_SIGNING_URL||!env.FORTRESS_SIGNING_API_TOKEN)throw new Error('FORTRESS signing service is not configured');
  const response=await fetch(new URL('/v1/sign',env.FORTRESS_SIGNING_URL),{
    method:'POST',headers:{authorization:'Bearer '+env.FORTRESS_SIGNING_API_TOKEN,'content-type':'application/json'},
    body:JSON.stringify({payload:zone,purpose:'izakhono-edge-dns-zone'})
  });
  const result:any=await response.json().catch(()=>({}));
  if(!response.ok||!result.envelope||!result.signingKeyId)throw new Error('FORTRESS refused DNS zone signing ('+response.status+')');
  return result;
}

export async function publishDnsZoneRevision(db:D1Database,env:DnsAuthorityEnv,zoneId:string,actor='owner'){
  if(!env.DNS_AUTHORITY_URL||!env.EDGE_DNS_ADMIN_TOKEN)throw new Error('Private DNS authority activation endpoint is not configured');
  const zone=await db.prepare('SELECT * FROM dns_zones WHERE id=?').bind(zoneId).first<any>();
  if(!zone)throw new Error('DNS zone not found');
  if(!zone.ownership_verified_at)throw new Error('DNS zone ownership must be verified before signing');
  if(String(zone.primary_nameserver).endsWith('.invalid')||String(zone.secondary_nameserver).endsWith('.invalid'))throw new Error('Registered IZAKHONO authority nameservers are not configured');
  const proof=await db.prepare("SELECT id,verified_at FROM dns_ownership_challenges WHERE zone_id=? AND status='verified' ORDER BY verified_at DESC LIMIT 1")
    .bind(zoneId).first<any>();
  if(!proof?.verified_at)throw new Error('Verified DNS ownership proof is missing');
  const recordRows=await db.prepare("SELECT id,name,type,ttl,priority,value,enabled FROM dns_records WHERE zone_id=? AND enabled=1 AND type NOT IN ('NS','SOA') ORDER BY name,type,value")
    .bind(zoneId).all<any>();
  const records=(recordRows.results||[]).map(row=>{
    const record:any={name:row.name,type:row.type,ttl:Number(row.ttl),value:row.value};
    if(row.priority!==null&&row.priority!==undefined)record.priority=Number(row.priority);
    validateDnsRecord({...record,enabled:true});
    return record;
  });
  const latest=await db.prepare('SELECT revision,serial FROM dns_zone_revisions WHERE zone_id=? ORDER BY revision DESC LIMIT 1')
    .bind(zoneId).first<any>();
  const revision=Number(latest?.revision||0)+1;
  const serial=nextSerial(Math.max(Number(zone.serial||0),Number(latest?.serial||0)));
  if(!Number.isSafeInteger(revision)||revision<1||serial>0xffffffff)throw new Error('DNS zone revision or SOA serial is exhausted');
  const zoneBundle={
    schemaVersion:1,tenantId:String(zone.customer_id),revision,createdAt:new Date().toISOString(),
    ownershipVerifiedAt:new Date(proof.verified_at).toISOString(),ownershipProofId:String(proof.id),
    zone:String(zone.zone_name),serial,ttl:300,
    nameservers:[String(zone.primary_nameserver),String(zone.secondary_nameserver)],records
  };
  const signed=await signZoneWithFortress(env,zoneBundle);
  const envelope=signed.envelope;
  if(envelope.algorithm!=='Ed25519'||typeof envelope.digest!=='string'||typeof envelope.signature!=='string')throw new Error('FORTRESS returned an invalid DNS signature envelope');
  const revisionId=id('dns_revision');
  await db.prepare("INSERT INTO dns_zone_revisions(id,zone_id,revision,serial,zone_bundle_json,digest_sha256,signature,signing_key_id,ownership_challenge_id,status,created_by) VALUES(?,?,?,?,?,?,?,?,?,'signed',?)")
    .bind(revisionId,zoneId,revision,serial,JSON.stringify(zoneBundle),envelope.digest,envelope.signature,String(signed.signingKeyId),String(proof.id),actor).run();
  await db.prepare('UPDATE dns_zones SET serial=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(serial,zoneId).run();
  await audit(db,zoneId,'zone.revision.signed',{revision,serial,digest:envelope.digest,signingKeyId:signed.signingKeyId,ownershipChallengeId:proof.id});
  const response=await fetch(new URL('/v1/zones/activate',env.DNS_AUTHORITY_URL),{
    method:'POST',headers:{authorization:'Bearer '+env.EDGE_DNS_ADMIN_TOKEN,'content-type':'application/json'},
    body:JSON.stringify({zone:zoneBundle,envelope})
  });
  const activation:any=await response.json().catch(()=>({}));
  if(!response.ok||activation.activated!==true){
    await db.prepare("UPDATE dns_zone_revisions SET status='failed' WHERE id=?").bind(revisionId).run();
    await db.prepare("INSERT INTO dns_activation_events(id,zone_id,revision,status,evidence_json) VALUES(?,?,?,'failed',?)")
      .bind(id('dns_activation'),zoneId,revision,JSON.stringify(activation).slice(0,12000)).run();
    await audit(db,zoneId,'zone.activation.failed',{revision,activation});
    throw new Error('Authoritative DNS activation failed: '+String(activation.reason||activation.error||response.status));
  }
  const evidence={
    scope:activation.scope||'local-authoritative-server',serial:activation.serial||serial,
    secondaryConfigured:activation.secondaryConfigured===true,
    externalSecondaryVerified:activation.externalSecondaryVerified===true,
    externalResolverVerified:activation.externalResolverVerified===true
  };
  await db.prepare("UPDATE dns_zone_revisions SET status='activated' WHERE id=?").bind(revisionId).run();
  await db.prepare("INSERT INTO dns_activation_events(id,zone_id,revision,status,evidence_json) VALUES(?,?,?,'activated',?)")
    .bind(id('dns_activation'),zoneId,revision,JSON.stringify(evidence)).run();
  await db.prepare('UPDATE dns_zones SET last_published_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(zoneId).run();
  await audit(db,zoneId,'zone.activation.local',{revision,evidence});
  return {ok:true,revision,serial,activation:evidence,published:false,status:evidence.externalSecondaryVerified?'primary_and_secondary_active_pending_delegation':'primary_active_secondary_pending',nextGate:'verify parent delegation and independent public recursive resolvers'};
}
