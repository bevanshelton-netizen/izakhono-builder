import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createEd25519SigningService, createEdgeDnsZoneSignerAdapter, loadEd25519SigningService } from './ed25519-signing.js';

function fixture() {
  const pair=generateKeyPairSync('ed25519');
  return {
    privateKeyPem:pair.privateKey.export({type:'pkcs8',format:'pem'}).toString(),
    publicKeyPem:pair.publicKey.export({type:'spki',format:'pem'}).toString()
  };
}

test('signs payloads without exposing private key material and verifies the exact payload',()=>{
  const keys=fixture();
  const service=createEd25519SigningService({keyId:'edge-dns-key-01',...keys});
  const payload={schemaVersion:1,tenantId:'tenant_one',zone:'example.org',revision:1};
  const signed=service.signPayload({payload,purpose:'izakhono-edge-dns-zone'});
  assert.equal(signed.signingKeyId,'edge-dns-key-01');
  assert.equal(signed.envelope.algorithm,'Ed25519');
  assert.deepEqual(service.verifyPayload({payload,envelope:signed.envelope,purpose:'izakhono-edge-dns-zone'}),{valid:true,reason:null});
  assert.equal(JSON.stringify(signed).includes('PRIVATE KEY'),false);
  assert.equal(service.resolvePublicKey({tenantId:'tenant-uuid',keyId:'edge-dns-key-01',purpose:'izakhono-edge-dns-zone'}).asymmetricKeyType,'ed25519');
});

test('rejects payload tampering and keys used for a different purpose',()=>{
  const keys=fixture();
  const service=createEd25519SigningService({keyId:'edge-dns-key-02',...keys});
  const payload={zone:'example.org',revision:2};
  const signed=service.signPayload({payload,purpose:'izakhono-edge-dns-zone'});
  assert.equal(service.verifyPayload({payload:{...payload,zone:'attacker.example'},envelope:signed.envelope,purpose:'izakhono-edge-dns-zone'}).valid,false);
  assert.throws(()=>service.signPayload({payload,purpose:'izakhono-edge-config'}),/signing_purpose_not_allowed/);
});

test('rejects mismatched key pairs and missing key configuration',()=>{
  const first=fixture(),second=fixture();
  assert.throws(()=>createEd25519SigningService({keyId:'edge-key-03',privateKeyPem:first.privateKeyPem,publicKeyPem:second.publicKeyPem}),/signing_key_pair_mismatch/);
  assert.throws(()=>loadEd25519SigningService({}),/private_key_not_configured/);
});

test('loads base64 PEM material only from FORTRESS secret environment variables',()=>{
  const keys=fixture();
  const service=loadEd25519SigningService({
    FORTRESS_EDGE_DNS_SIGNING_KEY_ID:'edge-key-04',
    FORTRESS_EDGE_DNS_SIGNING_PRIVATE_KEY_B64:Buffer.from(keys.privateKeyPem).toString('base64'),
    FORTRESS_EDGE_DNS_SIGNING_PUBLIC_KEY_B64:Buffer.from(keys.publicKeyPem).toString('base64')
  });
  assert.equal(service.keyId,'edge-key-04');
  assert.equal(service.signPayload({payload:{zone:'example.org'},purpose:'izakhono-edge-dns-zone'}).envelope.algorithm,'Ed25519');
});

test('adapts the FORTRESS signer directly to the EDGE zone revision service contract',()=>{
  const keys=fixture();
  const service=createEd25519SigningService({keyId:'edge-dns-key-05',...keys});
  const adapter=createEdgeDnsZoneSignerAdapter(service);
  const zone={tenantId:'tenant_one',zone:'example.org',revision:1};
  const signed=adapter.signBundle({zone});
  assert.equal(signed.signingKeyId,'edge-dns-key-05');
  assert.equal(service.verifyPayload({payload:zone,envelope:signed.envelope,purpose:'izakhono-edge-dns-zone'}).valid,true);
  assert.equal(adapter.resolvePublicKey({tenantId:'tenant-uuid',keyId:signed.signingKeyId}).asymmetricKeyType,'ed25519');
});
