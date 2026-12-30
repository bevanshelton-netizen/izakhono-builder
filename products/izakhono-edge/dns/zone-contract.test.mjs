import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { signZoneBundle, verifyZoneBundle, validateZoneBundle } from './zone-contract.mjs';

const zone={schemaVersion:1,tenantId:'tenant_edge01',revision:1,createdAt:'2026-12-30T12:00:00.000Z',ownershipVerifiedAt:'2026-12-30T12:01:00.000Z',ownershipProofId:'proof_ci001',zone:'example.org',serial:2026123001,ttl:300,nameservers:['ns1.dns.example.org','ns2.dns.example.org'],records:[{type:'A',name:'@',value:'1.1.1.1',ttl:300}]};

test('validates and signs tenant-scoped DNS zone bundles',()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  assert.equal(validateZoneBundle(zone).valid,true);
  const envelope=signZoneBundle(zone,privateKey);
  assert.equal(verifyZoneBundle(zone,envelope,publicKey).valid,true);
  const altered=structuredClone(zone); altered.records[0].value='8.8.8.8';
  assert.equal(verifyZoneBundle(altered,envelope,publicKey).valid,false);
});
test('rejects invalid zone ownership scope, stale revision shape and missing ownership proof',()=>{
  assert.equal(validateZoneBundle({...zone,tenantId:'../escape'}).valid,false);
  assert.equal(validateZoneBundle({...zone,revision:0}).valid,false);
  assert.equal(validateZoneBundle({...zone,serial:0x100000000}).valid,false);
  assert.equal(validateZoneBundle({...zone,ownershipVerifiedAt:undefined,ownershipProofId:undefined}).valid,false);
});
