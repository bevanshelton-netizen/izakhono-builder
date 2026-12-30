import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { authorizeTenantRequest } from './control-plane-auth.mjs';
import { signZoneBundle } from '../dns/zone-contract.mjs';
import { replaceZoneRecords, createSignedZoneRevision, activateSignedZoneRevision, recordZoneActivation, createFortressSignerCallbacks } from './zone-revision-service.mjs';

const tenantId='6b8f4b6a-1a5d-4d13-9a54-2d7c8b9f1023';
const zoneId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const proofId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const request=new Request('https://edge-control.invalid',{headers:{authorization:'Bearer signed.token'}});
const keys=generateKeyPairSync('ed25519');
const records=[{type:'A',name:'@',value:'1.1.1.1',ttl:300}];
const nameservers=['ns1.dns.example.org','ns2.dns.example.org'];

async function contextFor(role='admin'){
  const result=await authorizeTenantRequest({
    request,requestedTenantId:tenantId,
    verifyAccessToken:async()=>({sub:'operator-1'}),
    findTenantMembership:async({subject,tenantId:id})=>({subject,tenantId:id,role,status:'active'})
  });
  return result.context;
}
function mockPool({zoneStatus='verified',proof=true,ownershipVerified=true,latest=null,recordRows=records.map(record=>({record_data:record}))}={}){
  const calls=[];
  const client={
    async query(sql,params){
      calls.push({sql,params});
      if(sql.includes('SELECT fqdn,status')||sql.includes('SELECT z.fqdn,z.status')){
        return {rows:[{fqdn:'example.org',status:zoneStatus,ownership_verified_at:ownershipVerified?'2026-12-30T12:00:00.000Z':null,tenant_slug:'tenant-one'}]};
      }
      if(sql.includes('SELECT id,verified_at FROM edge.zone_ownership_challenges'))return {rows:proof?[{id:proofId,verified_at:'2026-12-30T12:00:00.000Z'}]:[]};
      if(sql.includes('SELECT record_data FROM edge.zone_records'))return {rows:recordRows};
      if(sql.includes('SELECT revision,serial FROM edge.zone_revisions'))return {rows:latest?[latest]:[]};
      if(sql.includes('INSERT INTO edge.zone_revisions'))return {rows:[{id:'revision-row',revision:params[2],serial:params[3],digest_sha256:params[5],signing_key_id:params[7]}]};
      if(sql.includes('INSERT INTO edge.zone_activation_events'))return {rows:[{id:'activation-row',status:params[3],occurred_at:'2026-12-30T12:00:00.000Z'}]};
      return {rows:[]};
    },
    release(){calls.push({sql:'RELEASE'});}
  };
  return {pool:{connect:async()=>client},calls};
}

test('replaces DNS records only for an ownership-verified tenant zone',async()=>{
  const mock=mockPool();
  const result=await replaceZoneRecords({pool:mock.pool,tenantContext:await contextFor(),zoneId,records,nameservers});
  assert.equal(result.recordCount,1);
  assert.equal(result.status,'saved_not_published');
  assert.ok(mock.calls.some(x=>x.sql.includes('INSERT INTO edge.zone_records')));
  assert.ok(mock.calls.some(x=>x.sql.includes('zone.records.replaced')));
});
test('rejects private IP records before writing tenant DNS state',async()=>{
  const mock=mockPool();
  await assert.rejects(replaceZoneRecords({pool:mock.pool,tenantContext:await contextFor(),zoneId,records:[{type:'A',name:'@',value:'127.0.0.1'}],nameservers}),/public IPv4/);
  assert.equal(mock.calls.some(x=>x.sql.includes('INSERT INTO edge.zone_records')),false);
});
test('creates and persists a signed zone revision tied to the verified TXT challenge',async()=>{
  const mock=mockPool();
  const result=await createSignedZoneRevision({
    pool:mock.pool,tenantContext:await contextFor(),zoneId,nameservers,
    signBundle:async({zone})=>({envelope:signZoneBundle(zone,keys.privateKey),signingKeyId:'edge-dns-key-01'}),
    resolvePublicKey:async({keyId,purpose})=>{assert.equal(keyId,'edge-dns-key-01');assert.equal(purpose,'izakhono-edge-dns-zone');return keys.publicKey;}
  });
  assert.equal(result.zone.ownershipProofId,proofId);
  assert.equal(result.zone.tenantId,'tenant-one');
  assert.equal(result.activationStatus,'not_submitted');
  assert.ok(mock.calls.some(x=>x.sql.includes('INSERT INTO edge.zone_revisions')));
});
test('refuses to sign a zone without a verified ownership challenge',async()=>{
  const mock=mockPool({proof:false});
  await assert.rejects(createSignedZoneRevision({
    pool:mock.pool,tenantContext:await contextFor(),zoneId,nameservers,
    signBundle:async()=>{throw new Error('must not sign');},resolvePublicKey:async()=>keys.publicKey
  }),(error)=>error.code==='OWNERSHIP_PROOF_NOT_FOUND');
});
test('rejects tampered zone bundle signature before revision persistence',async()=>{
  const mock=mockPool();
  await assert.rejects(createSignedZoneRevision({
    pool:mock.pool,tenantContext:await contextFor(),zoneId,nameservers,
    signBundle:async({zone})=>({envelope:signZoneBundle({...zone,revision:zone.revision+1},keys.privateKey),signingKeyId:'edge-dns-key-01'}),
    resolvePublicKey:async()=>keys.publicKey
  }),(error)=>error.code==='INVALID_SIGNATURE');
  assert.equal(mock.calls.some(x=>x.sql.includes('INSERT INTO edge.zone_revisions')),false);
});
test('submits only signed zone bundles to the private authority agent',async()=>{
  let requestOptions;
  const result=await activateSignedZoneRevision({
    zone:{zone:'example.org',serial:2026123001},envelope:{algorithm:'Ed25519',digest:'a'.repeat(64),signature:'signature'},
    endpoint:'http://edge-dns-agent:8288',token:'x'.repeat(48),
    fetchImpl:async(url,options)=>{requestOptions={url:String(url),options};return {ok:true,json:async()=>({activated:true,scope:'local-authoritative-server',zone:'example.org',serial:2026123001,externalSecondaryVerified:true})};}
  });
  assert.equal(result.activated,true);
  assert.equal(result.externalSecondaryVerified,true);
  assert.equal(requestOptions.url,'http://edge-dns-agent:8288/v1/zones/activate');
  assert.equal(requestOptions.options.method,'POST');
});
test('records activation evidence as an append-only event',async()=>{
  const mock=mockPool();
  const result=await recordZoneActivation({pool:mock.pool,tenantContext:await contextFor(),zoneId,revision:1,status:'activated',evidence:{scope:'local-authoritative-server'}});
  assert.equal(result.status,'activated');
  assert.ok(mock.calls.some(x=>x.sql.includes('INSERT INTO edge.zone_activation_events')));
});

test('connects EDGE zone signing and public-key resolution to the private FORTRESS API',async()=>{
  const pem=keys.publicKey.export({type:'spki',format:'pem'}).toString();
  const calls=[];
  const fortress=createFortressSignerCallbacks({
    endpoint:'http://fortress-signing:8290',token:'f'.repeat(48),
    fetchImpl:async(url,options)=>{
      calls.push({url:String(url),options});
      if(String(url).endsWith('/v1/sign'))return {ok:true,json:async()=>({ok:true,signingKeyId:'edge-dns-key-01',envelope:{algorithm:'Ed25519',digest:'a'.repeat(64),signature:'sig'}})};
      return {ok:true,json:async()=>({ok:true,keyId:'edge-dns-key-01',publicKeyPem:pem})};
    }
  });
  const signed=await fortress.signBundle({zone:{zone:'example.org'},purpose:'izakhono-edge-dns-zone'});
  const publicKey=await fortress.resolvePublicKey({tenantId,keyId:signed.signingKeyId,purpose:'izakhono-edge-dns-zone'});
  assert.equal(signed.signingKeyId,'edge-dns-key-01');
  assert.equal(publicKey.asymmetricKeyType,'ed25519');
  assert.equal(calls.length,2);
  assert.equal(calls[0].url,'http://fortress-signing:8290/v1/sign');
  assert.match(calls[1].url,/\/v1\/keys\/edge-dns-key-01\?purpose=izakhono-edge-dns-zone/);
});
