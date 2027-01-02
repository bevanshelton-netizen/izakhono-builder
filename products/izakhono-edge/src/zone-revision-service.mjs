import { createHash, createPublicKey } from 'node:crypto';
import { renderZone } from '../dns/zone-renderer.mjs';
import { verifyZoneBundle } from '../dns/zone-contract.mjs';
import { canonicalJson } from './config-contract.mjs';
import { withTenantTransaction } from './control-plane-auth.mjs';

const WRITE_ROLES=new Set(['owner','admin','operator']);
function fail(code,message=code){const error=new Error(message);error.code=code;throw error;}
function digest(value){return createHash('sha256').update(canonicalJson(value)).digest('hex');}
function requireWrite(context){if(!context||!WRITE_ROLES.has(context.role))fail('FORBIDDEN');}
function serialAfter(current){
  const next=Math.max(Math.floor(Date.now()/1000),Number(current||0)+1);
  if(!Number.isSafeInteger(next)||next>0xffffffff)fail('SOA_SERIAL_EXHAUSTED');
  return next;
}

export function createFortressSignerCallbacks({endpoint,token,fetchImpl=fetch}){
  if(typeof endpoint!=='string'||typeof token!=='string'||token.length<32)fail('FORTRESS_SIGNER_CONFIGURATION_INVALID');
  let base;try{base=new URL(endpoint);}catch{fail('FORTRESS_SIGNER_ENDPOINT_INVALID');}
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password)fail('FORTRESS_SIGNER_ENDPOINT_INVALID');
  const keyCache=new Map();
  async function request(url,options){
    let response;try{response=await fetchImpl(url,options);}catch{fail('FORTRESS_SIGNER_UNAVAILABLE');}
    const body=await response.json().catch(()=>({}));
    if(!response.ok||body.ok!==true)fail('FORTRESS_SIGNER_REJECTED',String(body.error||response.status));
    return body;
  }
  return {
    signBundle:async({zone,purpose='izakhono-edge-dns-zone'})=>{
      const body=await request(new URL('/v1/sign',base),{
        method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({payload:zone,purpose})
      });
      return {envelope:body.envelope,signingKeyId:body.signingKeyId};
    },
    resolvePublicKey:async({tenantId,keyId,purpose='izakhono-edge-dns-zone'})=>{
      if(!tenantId)fail('FORTRESS_TENANT_CONTEXT_REQUIRED');
      const cacheKey=keyId+':'+purpose;
      if(keyCache.has(cacheKey))return keyCache.get(cacheKey);
      const url=new URL('/v1/keys/'+encodeURIComponent(keyId),base);url.searchParams.set('purpose',purpose);
      const body=await request(url,{headers:{authorization:'Bearer '+token}});
      if(typeof body.publicKeyPem!=='string')fail('FORTRESS_PUBLIC_KEY_INVALID');
      const publicKey=createPublicKey(body.publicKeyPem);
      keyCache.set(cacheKey,publicKey);
      return publicKey;
    }
  };
}

export async function replaceZoneRecords({pool,tenantContext,zoneId,records,nameservers,ttl=300}){
  requireWrite(tenantContext);
  if(typeof zoneId!=='string'||!Array.isArray(records)||records.length>500||!Array.isArray(nameservers)||nameservers.length<2)fail('INVALID_INPUT');
  return withTenantTransaction({pool,tenantContext},async(db,context)=>{
    const result=await db.query("SELECT fqdn,status,ownership_verified_at FROM edge.zones WHERE tenant_id=$1::uuid AND id=$2::uuid FOR UPDATE",[context.tenantId,zoneId]);
    const zone=result.rows[0];
    if(!zone||!['verified','active'].includes(zone.status)||!zone.ownership_verified_at)fail('ZONE_NOT_VERIFIED');
    renderZone({zone:zone.fqdn,serial:1,ttl,nameservers,records});
    await db.query('DELETE FROM edge.zone_records WHERE tenant_id=$1::uuid AND zone_id=$2::uuid',[context.tenantId,zoneId]);
    for(const record of records){
      await db.query("INSERT INTO edge.zone_records(tenant_id,zone_id,record_key,record_type,record_name,record_data) VALUES($1::uuid,$2::uuid,$3,$4,$5,$6::jsonb)",
        [context.tenantId,zoneId,digest(record),record.type,record.name,JSON.stringify(record)]);
    }
    await db.query("INSERT INTO edge.audit_events(tenant_id,actor_id,action,target_type,target_id,event_data) VALUES($1::uuid,$2,'zone.records.replaced','zone',$3,$4::jsonb)",
      [context.tenantId,context.subject,zoneId,JSON.stringify({recordCount:records.length,ttl,nameservers})]);
    return {zoneId,recordCount:records.length,status:'saved_not_published'};
  });
}

export async function createSignedZoneRevision({pool,tenantContext,zoneId,nameservers,ttl=300,signBundle,resolvePublicKey}){
  requireWrite(tenantContext);
  if(typeof zoneId!=='string'||!Array.isArray(nameservers)||nameservers.length<2||typeof signBundle!=='function'||typeof resolvePublicKey!=='function')fail('INVALID_INPUT');
  return withTenantTransaction({pool,tenantContext},async(db,context)=>{
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[context.tenantId+':dns:'+zoneId]);
    const zoneResult=await db.query("SELECT z.fqdn,z.status,z.ownership_verified_at,t.slug AS tenant_slug FROM edge.zones z JOIN edge.tenants t ON t.id=z.tenant_id WHERE z.tenant_id=$1::uuid AND z.id=$2::uuid FOR UPDATE OF z",[context.tenantId,zoneId]);
    const zoneRow=zoneResult.rows[0];
    if(!zoneRow||!['verified','active'].includes(zoneRow.status)||!zoneRow.ownership_verified_at)fail('ZONE_NOT_VERIFIED');
    const proofResult=await db.query("SELECT id,verified_at FROM edge.zone_ownership_challenges WHERE tenant_id=$1::uuid AND zone_id=$2::uuid AND status='verified' ORDER BY verified_at DESC LIMIT 1",[context.tenantId,zoneId]);
    const proof=proofResult.rows[0];
    if(!proof||!proof.verified_at)fail('OWNERSHIP_PROOF_NOT_FOUND');
    const recordResult=await db.query("SELECT record_data FROM edge.zone_records WHERE tenant_id=$1::uuid AND zone_id=$2::uuid ORDER BY record_name,record_type,record_key",[context.tenantId,zoneId]);
    const records=recordResult.rows.map(row=>row.record_data);
    const latestResult=await db.query("SELECT revision,serial FROM edge.zone_revisions WHERE tenant_id=$1::uuid AND zone_id=$2::uuid ORDER BY revision DESC LIMIT 1",[context.tenantId,zoneId]);
    const latest=latestResult.rows[0];
    const revision=Number(latest?.revision||0)+1;
    if(!Number.isSafeInteger(revision)||revision<1)fail('ZONE_REVISION_EXHAUSTED');
    const zoneBundle={
      schemaVersion:1,tenantId:zoneRow.tenant_slug,revision,
      createdAt:new Date().toISOString(),ownershipVerifiedAt:new Date(proof.verified_at).toISOString(),
      ownershipProofId:proof.id,zone:zoneRow.fqdn,serial:serialAfter(latest?.serial),ttl,nameservers,records
    };
    renderZone(zoneBundle);
    let signed;
    try{signed=await signBundle({zone:zoneBundle,tenantId:context.tenantId,purpose:'izakhono-edge-dns-zone'});}
    catch{fail('SIGNING_SERVICE_UNAVAILABLE');}
    const envelope=signed?.envelope||signed;
    const signingKeyId=signed?.signingKeyId||signed?.keyId;
    if(!envelope||typeof signingKeyId!=='string'||signingKeyId.length<1||signingKeyId.length>128)fail('SIGNING_RESPONSE_INVALID');
    let publicKey;
    try{publicKey=await resolvePublicKey({tenantId:context.tenantId,keyId:signingKeyId,purpose:'izakhono-edge-dns-zone'});}
    catch{fail('SIGNING_KEY_UNAVAILABLE');}
    if(!publicKey)fail('SIGNING_KEY_UNAVAILABLE');
    const verification=verifyZoneBundle(zoneBundle,envelope,publicKey);
    if(!verification.valid)fail('INVALID_SIGNATURE',verification.reason);
    const inserted=await db.query("INSERT INTO edge.zone_revisions(tenant_id,zone_id,revision,serial,zone_bundle,digest_sha256,signature,signing_key_id,ownership_challenge_id,created_by) VALUES($1::uuid,$2::uuid,$3,$4,$5::jsonb,$6,$7,$8,$9::uuid,$10) RETURNING id,revision,serial,digest_sha256,signing_key_id,created_at",
      [context.tenantId,zoneId,revision,zoneBundle.serial,JSON.stringify(zoneBundle),envelope.digest,envelope.signature,signingKeyId,proof.id,context.subject]);
    await db.query("INSERT INTO edge.audit_events(tenant_id,actor_id,action,target_type,target_id,event_data) VALUES($1::uuid,$2,'zone.revision.signed','zone',$3,$4::jsonb)",
      [context.tenantId,context.subject,zoneId,JSON.stringify({revision,serial:zoneBundle.serial,digest:envelope.digest,signingKeyId,ownershipProofId:proof.id})]);
    return {revision:inserted.rows[0],zone:zoneBundle,envelope,activationStatus:'not_submitted'};
  });
}

export async function activateSignedZoneRevision({zone,envelope,endpoint,token,fetchImpl=fetch}){
  if(!zone||!envelope||typeof endpoint!=='string'||typeof token!=='string'||token.length<32)fail('INVALID_INPUT');
  let url;try{url=new URL('/v1/zones/activate',endpoint);}catch{fail('AUTHORITY_ENDPOINT_INVALID');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)fail('AUTHORITY_ENDPOINT_INVALID');
  let response;try{response=await fetchImpl(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({zone,envelope})});}
  catch{fail('AUTHORITY_UNAVAILABLE');}
  const body=await response.json().catch(()=>({}));
  if(!response.ok||body.activated!==true)fail('AUTHORITY_ACTIVATION_FAILED',String(body.reason||body.error||response.status));
  return {activated:true,scope:body.scope||'unknown',zone:body.zone||zone.zone,serial:body.serial||zone.serial,secondaryConfigured:body.secondaryConfigured===true,externalSecondaryVerified:body.externalSecondaryVerified===true,externalResolverVerified:body.externalResolverVerified===true};
}

export async function recordZoneActivation({pool,tenantContext,zoneId,revision,status,evidence={}}){
  requireWrite(tenantContext);
  if(!['activated','rejected','failed','rolled_back'].includes(status)||!Number.isSafeInteger(revision)||revision<1)fail('INVALID_INPUT');
  let serializedEvidence;try{serializedEvidence=JSON.stringify(evidence);}catch{fail('INVALID_EVIDENCE');}
  if(typeof serializedEvidence!=='string'||Buffer.byteLength(serializedEvidence)>12000)fail('EVIDENCE_TOO_LARGE');
  return withTenantTransaction({pool,tenantContext},async(db,context)=>{
    const result=await db.query("INSERT INTO edge.zone_activation_events(tenant_id,zone_id,revision,status,evidence,actor_id) VALUES($1::uuid,$2::uuid,$3,$4,$5::jsonb,$6) RETURNING id,status,occurred_at",
      [context.tenantId,zoneId,revision,status,serializedEvidence,context.subject]);
    await db.query("INSERT INTO edge.audit_events(tenant_id,actor_id,action,target_type,target_id,event_data) VALUES($1::uuid,$2,'zone.activation.evidence','zone',$3,$4::jsonb)",
      [context.tenantId,context.subject,zoneId,JSON.stringify({revision,status,evidence})]);
    return result.rows[0];
  });
}
