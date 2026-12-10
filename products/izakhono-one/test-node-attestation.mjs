import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { canonicalizeAttestationStatement, createNodeAttestationService } from './services/node-attestation.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ type:'spki', format:'pem' });
const fingerprint = createHash('sha256').update(publicKeyPem).digest('hex');
let now = Date.parse('2026-12-05T12:00:00.000Z');

function makeStore() {
  const challenges = new Map();
  const committed = [];
  return {
    challenges,
    committed,
    async createChallenge(challenge) { challenges.set(challenge.challenge_id, { ...challenge, used_at:null }); return { ok:true }; },
    async readChallenge(id) { return { ok:true, challenge:challenges.get(id) || null }; },
    async getActiveNodeKey(nodeId, keyId) {
      return { ok:true, key:nodeId==='NODE01' && keyId==='key-01' ? { active:true, public_key_pem:publicKeyPem, fingerprint } : null };
    },
    async commitVerifiedAttestation(input) {
      const challenge=challenges.get(input.challenge_id);
      if (!challenge || challenge.used_at || challenge.nonce!==input.nonce || challenge.expires_at<=new Date(now).toISOString()) {
        return { ok:false, status:409, reason:'challenge_expired_or_consumed' };
      }
      challenge.used_at=input.verified_at;
      committed.push(input);
      return { ok:true };
    }
  };
}

const owner={ id:'owner-1', role:'owner', authenticated:true, verified:true, session_verified:true };
const releaseDigest='sha256:'+'a'.repeat(64);
const store=makeStore();
const evidenceVerifier={ async verify() { return { ok:true, health_verified:true, security_verified:true, evidence_reference:'probe-bundle-01', verifier:'trusted-evidence-service' }; } };
const service=createNodeAttestationService({ store, evidenceVerifier, clock:()=>now });
let denied=await service.createChallenge({ principal:{role:'member',authenticated:true,verified:true}, node_id:'NODE01', workload_id:'izakhono-one', environment:'production', release_digest:releaseDigest });
assert.equal(denied.reason,'owner_authorization_required');
const sessionless=await service.createChallenge({principal:{id:'owner-1',role:'owner',authenticated:true,verified:true},node_id:'NODE01',workload_id:'izakhono-one',environment:'production',release_digest:releaseDigest});
assert.equal(sessionless.reason,'owner_authorization_required','owner without active-session proof must be denied');

const created=await service.createChallenge({ principal:owner, node_id:'NODE01', workload_id:'izakhono-one', environment:'production', release_digest:releaseDigest });
assert.equal(created.ok,true);
assert.equal(Buffer.from(created.challenge.nonce,'base64url').length,32);
assert.equal(Date.parse(created.challenge.expires_at)-Date.parse(created.challenge.issued_at),60000);

function signedStatement(challenge) {
  const statement={
    protocol_version:1,
    algorithm:'Ed25519',
    challenge_id:challenge.challenge_id,
    nonce:challenge.nonce,
    node_id:challenge.node_id,
    workload_id:challenge.workload_id,
    environment:challenge.environment,
    release_digest:challenge.release_digest,
    expires_at:challenge.expires_at,
    key_id:'key-01',
    runtime_version:'node-22',
    health_evidence:{ probe_id:'probe-01' },
    security_evidence:{ scan_id:'scan-01' },
    created_at:new Date(now).toISOString()
  };
  const signature=sign(null,Buffer.from(canonicalizeAttestationStatement(statement),'utf8'),privateKey).toString('base64url');
  return { statement, signature };
}
const signed=signedStatement(created.challenge);
const [first,second]=await Promise.all([
 service.submitAttestation({challenge_id:created.challenge.challenge_id,...signed}),
 service.submitAttestation({challenge_id:created.challenge.challenge_id,...signed})
]);
assert.equal([first,second].filter(x=>x.ok).length,1,'one challenge can be consumed only once');
assert.equal(store.committed.length,1);
assert.equal(store.committed[0].evidence.health_verified,true);
assert.equal(store.committed[0].evidence.security_verified,true);

const expiredStore=makeStore();
const expiredService=createNodeAttestationService({store:expiredStore,evidenceVerifier,clock:()=>now});
const expired=await expiredService.createChallenge({principal:owner,node_id:'NODE01',workload_id:'izakhono-one',environment:'production',release_digest:releaseDigest});
now+=60001;
const expiredSigned=signedStatement(expired.challenge);
const expiryResult=await expiredService.submitAttestation({challenge_id:expired.challenge.challenge_id,...expiredSigned});
assert.equal(expiryResult.reason,'challenge_expired');

const mismatchStore=makeStore();
const mismatchService=createNodeAttestationService({store:mismatchStore,evidenceVerifier,clock:()=>now});
const mismatch=await mismatchService.createChallenge({principal:owner,node_id:'NODE01',workload_id:'izakhono-one',environment:'production',release_digest:releaseDigest});
const mismatchSigned=signedStatement(mismatch.challenge);
mismatchSigned.statement.release_digest='sha256:'+'b'.repeat(64);
mismatchSigned.signature=sign(null,Buffer.from(canonicalizeAttestationStatement(mismatchSigned.statement),'utf8'),privateKey).toString('base64url');
const mismatchResult=await mismatchService.submitAttestation({challenge_id:mismatch.challenge.challenge_id,...mismatchSigned});
assert.equal(mismatchResult.reason,'attestation_challenge_binding_mismatch');

const unverifiedStore=makeStore();
const unverifiedService=createNodeAttestationService({store:unverifiedStore,evidenceVerifier:{async verify(){return {ok:true,health_verified:true,security_verified:false};}},clock:()=>now});
const unverified=await unverifiedService.createChallenge({principal:owner,node_id:'NODE01',workload_id:'izakhono-one',environment:'production',release_digest:releaseDigest});
const unverifiedSigned=signedStatement(unverified.challenge);
const unverifiedResult=await unverifiedService.submitAttestation({challenge_id:unverified.challenge.challenge_id,...unverifiedSigned});
assert.equal(unverifiedResult.reason,'independent_health_and_security_evidence_required');
assert.equal(unverifiedStore.committed.length,0);

console.log('NODE01 Ed25519 attestation tests: PASS');
