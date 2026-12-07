import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { canonicalizeAttestationStatement } from './services/node-attestation.mjs';
import { createNodeAttestationApi } from './services/node-attestation-api.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ type:'spki', format:'pem' });
const challenges = new Map();
const keys = new Map();
const calls = [];
const store = {
  async enrollKey(record) { keys.set(record.key_id, { ...record, status:'active' }); calls.push('enroll'); return { ok:true }; },
  async rotateKey(oldId, record) {
    const old=keys.get(oldId);
    if (!old || old.status!=='active') return { ok:false, status:404, reason:'active_key_not_found' };
    old.status='rotated'; keys.set(record.key_id,{...record,status:'active'}); calls.push('rotate'); return { ok:true };
  },
  async revokeKey(id) { const key=keys.get(id); if(!key||key.status!=='active')return {ok:false,status:404,reason:'active_key_not_found'};key.status='revoked';calls.push('revoke');return {ok:true}; },
  async createChallenge(challenge) { challenges.set(challenge.challenge_id,{...challenge,used_at:null}); return {ok:true}; },
  async readChallenge(id) { return {ok:true,challenge:challenges.get(id)||null}; },
  async getActiveNodeKey(nodeId,keyId) { const key=keys.get(keyId); return {ok:true,key:key&&key.node_id===nodeId&&key.status==='active'?{...key,active:true}:null}; },
  async commitVerifiedAttestation(input) { calls.push('commit'); return {ok:true}; }
};
const api=createNodeAttestationApi({store,authenticateOwner:async headers => headers?.['x-test-owner']==='owner-verified' ? {id:'test-owner-01',role:'owner',authenticated:true,verified:true,session_verified:true} : headers?.['x-test-owner']==='owner-without-session-check' ? {id:'test-owner-01',role:'owner',authenticated:true,verified:true} : null});
const ownerHeaders={'x-test-owner':'owner-verified'};
const noHeaders={};
const spoofedHeaders={'x-test-owner':'spoofed'};
const ownerWithoutSessionHeaders={'x-test-owner':'owner-without-session-check'};

let result=await api.enrollKey(noHeaders,'NODE01',{public_key_pem:publicKeyPem});
assert.equal(result.status,401);
result=await api.enrollKey(ownerWithoutSessionHeaders,'NODE01',{public_key_pem:publicKeyPem});
assert.equal(result.status,401,'verified owner identity without session verification must be denied');
result=await api.enrollKey(spoofedHeaders,'NODE01',{public_key_pem:publicKeyPem});
assert.equal(result.status,401);
result=await api.enrollKey(ownerHeaders,'NODE01',{public_key_pem:'not a public key'});
assert.equal(result.status,400);
result=await api.enrollKey(ownerHeaders,'NODE01',{public_key_pem:publicKeyPem});
assert.equal(result.ok,true);
const firstKey=result.key;
assert.equal(firstKey.algorithm,'Ed25519');
assert.equal(firstKey.fingerprint.length,64);
assert.equal(keys.get(firstKey.key_id).public_key_pem,publicKeyPem);

result=await api.createChallenge(noHeaders,{node_id:'NODE01',workload_id:'izakhono-one',environment:'staging',release_digest:'sha256:'+'a'.repeat(64)});
assert.equal(result.status,401);
const created=await api.createChallenge(ownerHeaders,{node_id:'NODE01',workload_id:'izakhono-one',environment:'staging',release_digest:'sha256:'+'a'.repeat(64)});
assert.equal(created.ok,true);

const statement={
  protocol_version:1,algorithm:'Ed25519',
  challenge_id:created.challenge.challenge_id,nonce:created.challenge.nonce,
  node_id:'NODE01',workload_id:'izakhono-one',environment:'staging',
  release_digest:created.challenge.release_digest,expires_at:created.challenge.expires_at,
  key_id:firstKey.key_id,created_at:created.challenge.issued_at
};
const signature=sign(null,Buffer.from(canonicalizeAttestationStatement(statement),'utf8'),privateKey).toString('base64url');
result=await api.submitAttestation('OTHER-NODE',{challenge_id:created.challenge.challenge_id,statement,signature});
assert.equal(result.reason,'attestation_node_route_mismatch');
result=await api.submitAttestation('NODE01',{challenge_id:created.challenge.challenge_id,statement,signature});
// No independently trusted evidence verifier is configured: the API must fail closed.
assert.equal(result.status,503);
assert.equal(result.reason,'independent_evidence_verifier_unavailable');
assert.equal(calls.includes('commit'),false);

const rotated=await api.rotateKey(ownerHeaders,'NODE01',firstKey.key_id,{public_key_pem:publicKeyPem});
assert.equal(rotated.ok,true);
assert.equal(keys.get(firstKey.key_id).status,'rotated');
const revoked=await api.revokeKey(ownerHeaders,'NODE01',rotated.key.key_id);
assert.equal(revoked.ok,true);
assert.equal(keys.get(rotated.key.key_id).status,'revoked');
assert.deepEqual(calls,['enroll','rotate','revoke']);

console.log('NODE01 attestation API tests: PASS');
