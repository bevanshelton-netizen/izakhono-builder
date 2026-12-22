import assert from "node:assert/strict";
import crypto from "node:crypto";
import {createNodeAttestationService} from "./node-attestation-service.mjs";
let now=Date.parse("2026-12-18T12:00:00Z"), failCommit=false;
const challenges=new Map(),keys=new Map(),evidence=[];
const store={
 async createChallenge(c){if(challenges.has(c.challengeId))throw Error("duplicate");challenges.set(c.challengeId,structuredClone(c));},
 async getChallenge({challengeId}){return structuredClone(challenges.get(challengeId)||null);},
 async getActiveNodeKey({nodeId,keyId}){return structuredClone(keys.get(nodeId+":"+keyId)||null);},
 async consumeChallengeAndRecordAttestation({challengeId,nonce,consumedAt,attestation}){const c=challenges.get(challengeId);if(failCommit||!c||c.usedAt!==null||c.nonce!==nonce||Date.parse(c.expiresAt)<=Date.parse(consumedAt))return false;c.usedAt=consumedAt;evidence.push(structuredClone(attestation));return true;}
};
const pair=crypto.generateKeyPairSync("ed25519"),pem=pair.publicKey.export({type:"spki",format:"pem"});
keys.set("NODE01:k1",{nodeId:"NODE01",keyId:"k1",algorithm:"Ed25519",publicKeyPem:pem,fingerprint:crypto.createHash("sha256").update(pem).digest("hex"),status:"active"});
const svc=createNodeAttestationService({store,clock:()=>now,random:n=>Buffer.alloc(n,7),authorizeOwner:async a=>a?.subject==="owner"});
const actor={subject:"owner"},digest="sha256:"+"a".repeat(64);
const issue=()=>svc.issueChallenge({nodeId:"NODE01",workloadId:"api",environment:"staging",releaseDigest:digest},actor);
function proof(c,patch={}){const statement={contract:"izakhono.node-attestation/v1",challengeId:c.challengeId,nonce:c.nonce,nodeId:c.nodeId,workloadId:c.workloadId,environment:c.environment,releaseDigest:c.releaseDigest,issuedAt:new Date(now).toISOString(),evidence:{health_verified:true,security_verified:true},...patch};const canonical=JSON.stringify(Object.fromEntries(Object.keys(statement).sort().map(k=>[k,statement[k]])));return {statement,signature:crypto.sign(null,Buffer.from(canonical),pair.privateKey).toString("base64")};}
const c=await issue();assert.equal(c.nonce.length,43);
await assert.rejects(()=>svc.issueChallenge({nodeId:"NODE01",workloadId:"api",environment:"staging",releaseDigest:digest},{subject:"intruder"}),{code:"owner_authorization_required"});
await assert.rejects(()=>svc.issueChallenge({nodeId:"NODE01",workloadId:"api",environment:"staging",releaseDigest:"latest"},actor),{code:"invalid_release_digest"});
const good=proof(c);
await assert.rejects(()=>svc.verifyAndRecord({challengeId:c.challengeId,nodeId:"NODE01",keyId:"k1",...proof(c,{nodeId:"NODE02"})}),{code:"attestation_binding_mismatch"});
const other=crypto.generateKeyPairSync("ed25519");
await assert.rejects(()=>svc.verifyAndRecord({challengeId:c.challengeId,nodeId:"NODE01",keyId:"k1",statement:good.statement,signature:crypto.sign(null,Buffer.from(JSON.stringify(good.statement)),other.privateKey).toString("base64")}),{code:"signature_verification_failed"});
await assert.rejects(()=>svc.verifyAndRecord({challengeId:c.challengeId,nodeId:"NODE01",keyId:"k1",statement:good.statement,signature:good.signature+"!"}),{code:"invalid_signature_encoding"});
assert.equal((await svc.verifyAndRecord({challengeId:c.challengeId,nodeId:"NODE01",keyId:"k1",...good})).ok,true);
assert.equal(evidence.length,1);
await assert.rejects(()=>svc.verifyAndRecord({challengeId:c.challengeId,nodeId:"NODE01",keyId:"k1",...good}),{code:"challenge_expired_or_consumed"});
const exp=await issue(),expProof=proof(exp);now+=30_001;
await assert.rejects(()=>svc.verifyAndRecord({challengeId:exp.challengeId,nodeId:"NODE01",keyId:"k1",...expProof}),{code:"challenge_expired_or_consumed"});
now+=1;const race=await issue(),raceProof=proof(race);failCommit=true;
await assert.rejects(()=>svc.verifyAndRecord({challengeId:race.challengeId,nodeId:"NODE01",keyId:"k1",...raceProof}),{code:"challenge_replayed_or_raced"});
assert.equal(evidence.length,1);
const stale=await issue(),staleProof=proof(stale,{issuedAt:new Date(now-30_001).toISOString()});
await assert.rejects(()=>svc.verifyAndRecord({challengeId:stale.challengeId,nodeId:"NODE01",keyId:"k1",...staleProof}),{code:"attestation_timestamp_invalid"});
const noEvidence=await issue(),noEvidenceProof=proof(noEvidence,{evidence:{health_verified:true,security_verified:false}});
await assert.rejects(()=>svc.verifyAndRecord({challengeId:noEvidence.challengeId,nodeId:"NODE01",keyId:"k1",...noEvidenceProof}),{code:"independent_attestation_evidence_required"});
const revoked=await issue(),revokedProof=proof(revoked);
const activeKey=keys.get("NODE01:k1");keys.set("NODE01:k1",{...activeKey,status:"revoked"});
await assert.rejects(()=>svc.verifyAndRecord({challengeId:revoked.challengeId,nodeId:"NODE01",keyId:"k1",...revokedProof}),{code:"active_node_key_required"});
keys.set("NODE01:k1",activeKey);
failCommit=false;
const concurrent=await issue(),concurrentProof=proof(concurrent);
const concurrentResults=await Promise.allSettled([
  svc.verifyAndRecord({challengeId:concurrent.challengeId,nodeId:"NODE01",keyId:"k1",...concurrentProof}),
  svc.verifyAndRecord({challengeId:concurrent.challengeId,nodeId:"NODE01",keyId:"k1",...concurrentProof})
]);
assert.equal(concurrentResults.filter(x=>x.status==="fulfilled").length,1);
assert.equal(concurrentResults.filter(x=>x.status==="rejected").length,1);
assert.equal(evidence.length,2);
console.log("NODE01 owner-issued challenge, binding, key, signature, expiry, evidence and replay tests passed.");
