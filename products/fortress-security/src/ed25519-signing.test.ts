import { describe, expect, it } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { createEd25519SigningService, loadEd25519SigningService } from './ed25519-signing.js';

function fixture() {
  const pair=generateKeyPairSync('ed25519');
  return {
    privateKeyPem:pair.privateKey.export({type:'pkcs8',format:'pem'}).toString(),
    publicKeyPem:pair.publicKey.export({type:'spki',format:'pem'}).toString()
  };
}

describe('FORTRESS Ed25519 signing service',()=>{
  it('signs payloads without exposing private key material and verifies the exact payload',()=>{
    const keys=fixture();
    const service=createEd25519SigningService({keyId:'edge-dns-key-01',...keys});
    const payload={schemaVersion:1,tenantId:'tenant_one',zone:'example.org',revision:1};
    const signed=service.signPayload({payload,purpose:'izakhono-edge-dns-zone'});
    expect(signed.signingKeyId).toBe('edge-dns-key-01');
    expect(signed.envelope.algorithm).toBe('Ed25519');
    expect(service.verifyPayload({payload,envelope:signed.envelope,purpose:'izakhono-edge-dns-zone'})).toEqual({valid:true,reason:null});
    expect(JSON.stringify(signed)).not.toContain('PRIVATE KEY');
    expect(service.resolvePublicKey({tenantId:'tenant-uuid',keyId:'edge-dns-key-01',purpose:'izakhono-edge-dns-zone'}).asymmetricKeyType).toBe('ed25519');
  });

  it('rejects payload tampering and keys used for a different purpose',()=>{
    const keys=fixture();
    const service=createEd25519SigningService({keyId:'edge-dns-key-02',...keys});
    const payload={zone:'example.org',revision:2};
    const signed=service.signPayload({payload,purpose:'izakhono-edge-dns-zone'});
    expect(service.verifyPayload({payload:{...payload,zone:'attacker.example'},envelope:signed.envelope,purpose:'izakhono-edge-dns-zone'}).valid).toBe(false);
    expect(()=>service.signPayload({payload,purpose:'izakhono-edge-config'})).toThrow('signing_purpose_not_allowed');
  });

  it('rejects mismatched key pairs and missing key configuration',()=>{
    const first=fixture(),second=fixture();
    expect(()=>createEd25519SigningService({keyId:'edge-key-03',privateKeyPem:first.privateKeyPem,publicKeyPem:second.publicKeyPem})).toThrow('signing_key_pair_mismatch');
    expect(()=>loadEd25519SigningService({})).toThrow('private_key_not_configured');
  });

  it('loads base64 PEM material only from FORTRESS secret environment variables',()=>{
    const keys=fixture();
    const service=loadEd25519SigningService({
      FORTRESS_EDGE_DNS_SIGNING_KEY_ID:'edge-key-04',
      FORTRESS_EDGE_DNS_SIGNING_PRIVATE_KEY_B64:Buffer.from(keys.privateKeyPem).toString('base64'),
      FORTRESS_EDGE_DNS_SIGNING_PUBLIC_KEY_B64:Buffer.from(keys.publicKeyPem).toString('base64')
    });
    expect(service.keyId).toBe('edge-key-04');
    expect(service.signPayload({payload:{zone:'example.org'},purpose:'izakhono-edge-dns-zone'}).envelope.algorithm).toBe('Ed25519');
  });
});
