import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { canonicalizeAttestationStatement, createNodeAttestationService } from './services/node-attestation.mjs';
import { canonicalizeProviderEvidence, createHttpNodeEvidenceProvider } from './services/http-node-evidence-provider.mjs';

let now=Date.now();
const clock=()=>now;
const nodePair=generateKeyPairSync('ed25519');
const providerPair=generateKeyPairSync('ed25519');
const nodePublicPem=nodePair.publicKey.export({type:'spki',format:'pem'});
const providerPublicPem=providerPair.publicKey.export({type:'spki',format:'pem'});
const key={key_id:'node-key-1',node_id:'NODE01',public_key_pem:nodePublicPem,fingerprint:'f'.repeat(64),active:true};
const challenges=new Map();
const committed=[];
const store={
 async createChallenge(challenge){challenges.set(challenge.challenge_id,{...challenge,used_at:null});return {ok:true};},
 async readChallenge(id){const saved=challenges.get(id);return {ok:true,challenge:saved?{...saved,issued_at:new Date(saved.issued_at).toISOString().replace('Z','+00:00'),expires_at:new Date(saved.expires_at).toISOString().replace('Z','+00:00')}:null};},
 async getActiveNodeKey(nodeId,keyId){return {ok:true,key:nodeId==='NODE01'&&keyId===key.key_id?key:null};},
 async commitVerifiedAttestation(record){
  const challenge=challenges.get(record.challenge_id);
  if(!challenge||challenge.used_at)return {ok:false,status:409,reason:'challenge_already_consumed'};
  challenge.used_at=new Date(now).toISOString();
  committed.push(record);
  return {ok:true};
 }
};
let envelopeMode='valid';
const provider=createHttpNodeEvidenceProvider({
 endpoint:'https://observer.owned.example/v1/verify',token:'observer-service-token',
 providerId:'independent-observer-01',publicKeyPem:providerPublicPem,clock,
 fetchImpl:async(url,options)=>{
  const request=JSON.parse(options.body);
  const envelope={
   protocol_version:1,
   provider_id:'independent-observer-01',evidence_id:'observer-record-'+request.challenge_id,
   attested_statement_digest:request.attested_statement_digest,
   challenge_id:request.challenge_id,nonce:request.nonce,node_id:request.node_id,
   workload_id:request.workload_id,environment:request.environment,release_digest:request.release_digest,
   issued_at:new Date(now).toISOString(),expires_at:new Date(now+20_000).toISOString(),
   health_verified:true,security_verified:true
  };
  if(envelopeMode==='wrong-release')envelope.release_digest='sha256:'+'b'.repeat(64);
  if(envelopeMode==='security-failed')envelope.security_verified=false;
  const signature=sign(null,Buffer.from(canonicalizeProviderEvidence(envelope),'utf8'),providerPair.privateKey).toString('base64url');
  return {ok:true,status:200,text:async()=>JSON.stringify({...envelope,signature})};
 }
});
const service=createNodeAttestationService({store,evidenceVerifier:provider,clock});
const principal={id:'owner-test-01',authenticated:true,verified:true,session_verified:true,role:'owner'};
const created=await service.createChallenge({principal,node_id:'NODE01',workload_id:'izakhono-one',environment:'staging',release_digest:'sha256:'+'a'.repeat(64)});
assert.equal(created.ok,true);
const statement={
 protocol_version:1,algorithm:'Ed25519',challenge_id:created.challenge.challenge_id,
 nonce:created.challenge.nonce,node_id:'NODE01',workload_id:'izakhono-one',
 environment:'staging',release_digest:created.challenge.release_digest,
 expires_at:created.challenge.expires_at,key_id:key.key_id,created_at:created.challenge.issued_at
};
const signature=sign(null,Buffer.from(canonicalizeAttestationStatement(statement),'utf8'),nodePair.privateKey).toString('base64url');
let result=await service.submitAttestation({challenge_id:created.challenge.challenge_id,statement,signature});
assert.equal(result.ok,true);
assert.equal(result.attestation.health_verified,true);
assert.equal(result.attestation.security_verified,true);
assert.equal(committed.length,1);
assert.equal(committed[0].evidence.provider_evidence_digest.length,64);
result=await service.submitAttestation({challenge_id:created.challenge.challenge_id,statement,signature});
assert.equal(result.reason,'challenge_already_consumed');

const rejected=await service.createChallenge({principal,node_id:'NODE01',workload_id:'izakhono-one',environment:'staging',release_digest:'sha256:'+'a'.repeat(64)});
const rejectedStatement={...statement,challenge_id:rejected.challenge.challenge_id,nonce:rejected.challenge.nonce,expires_at:rejected.challenge.expires_at,created_at:rejected.challenge.issued_at};
const rejectedSignature=sign(null,Buffer.from(canonicalizeAttestationStatement(rejectedStatement),'utf8'),nodePair.privateKey).toString('base64url');
envelopeMode='wrong-release';
result=await service.submitAttestation({challenge_id:rejected.challenge.challenge_id,statement:rejectedStatement,signature:rejectedSignature});
assert.equal(result.ok,false);
assert.equal(result.reason,'independent_evidence_binding_mismatch');
assert.equal(committed.length,1);
envelopeMode='security-failed';
result=await service.submitAttestation({challenge_id:rejected.challenge.challenge_id,statement:rejectedStatement,signature:rejectedSignature});
assert.equal(result.ok,false);
assert.equal(result.reason,'independent_health_and_security_evidence_required');
assert.equal(committed.length,1);
console.log('NODE01 end-to-end signed node + independent provider attestation: PASS');
