import crypto from "node:crypto";
const CHALLENGE="izakhono.node-attestation-challenge/v1";
const CONTRACT="izakhono.node-attestation/v1";
const DIGEST=/^sha256:[a-f0-9]{64}$/;
const KEY_ID=/^[A-Za-z0-9._:-]{1,128}$/;
const FINGERPRINT=/^[a-f0-9]{64}$/;
const MAX_TTL=60_000, CLOCK_SKEW=30_000;
export class AttestationError extends Error {
  constructor(code,statusCode=400){super(code);this.name="AttestationError";this.code=code;this.statusCode=statusCode;}
}
function str(v,code,max=256){if(typeof v!=="string"||!v.length||v.length>max||v.trim()!==v)throw new AttestationError(code);return v;}
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype)return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
function json(v){return JSON.stringify(canonical(v));}
function signatureBytes(s){if(typeof s!=="string"||!/^(?:[A-Za-z0-9+/]{4}){21}[A-Za-z0-9+/]{2}==$/.test(s))throw new AttestationError("invalid_signature_encoding",401);const b=Buffer.from(s,"base64");if(b.length!==64||b.toString("base64")!==s)throw new AttestationError("invalid_signature_encoding",401);return b;}
export function createNodeAttestationService({store,authorizeOwner,clock=()=>Date.now(),random=n=>crypto.randomBytes(n)}){
  if(!store||!["getActiveNodeKey","getChallenge","createChallenge","consumeChallengeAndRecordAttestation"].every(k=>typeof store[k]==="function"))throw new TypeError("durable_atomic_attestation_store_required");
  if(typeof authorizeOwner!=="function")throw new TypeError("owner_authorizer_required");
  async function issueChallenge(input,actor){
    if(await authorizeOwner(actor,{action:"node.attestation.challenge.issue",nodeId:input?.nodeId})!==true)throw new AttestationError("owner_authorization_required",403);
    const nodeId=str(input?.nodeId,"invalid_node_id",128),workloadId=str(input?.workloadId,"invalid_workload_id",128),environment=str(input?.environment,"invalid_environment",32),releaseDigest=str(input?.releaseDigest,"invalid_release_digest",71);
    if(!DIGEST.test(releaseDigest))throw new AttestationError("invalid_release_digest");
    const ttl=input?.ttlMs??30_000;if(!Number.isInteger(ttl)||ttl<1000||ttl>MAX_TTL)throw new AttestationError("invalid_challenge_ttl");
    const t=clock(),record={contract:CHALLENGE,challengeId:crypto.randomUUID(),nonce:random(32).toString("base64url"),nodeId,workloadId,environment,releaseDigest,issuedAt:new Date(t).toISOString(),expiresAt:new Date(t+ttl).toISOString(),usedAt:null};
    await store.createChallenge(record);return {...record};
  }
  async function verifyAndRecord(input){
    const challengeId=str(input?.challengeId,"invalid_challenge_id",64),nodeId=str(input?.nodeId,"invalid_node_id",128),keyId=str(input?.keyId,"invalid_key_id",128);
    if(!KEY_ID.test(keyId))throw new AttestationError("invalid_key_id");
    const c=await store.getChallenge({challengeId});if(!c||c.contract!==CHALLENGE)throw new AttestationError("challenge_not_found",404);
    const now=clock(),issued=Date.parse(c.issuedAt),expires=Date.parse(c.expiresAt);
    if(!Number.isFinite(issued)||!Number.isFinite(expires)||issued>now+CLOCK_SKEW||expires<=now||expires<=issued||expires-issued>MAX_TTL||c.usedAt!==null)throw new AttestationError("challenge_expired_or_consumed",409);
    const s=input?.statement;
    if(!s||typeof s!=="object"||Array.isArray(s)||s.contract!==CONTRACT||s.challengeId!==c.challengeId||s.nonce!==c.nonce||s.nodeId!==c.nodeId||s.workloadId!==c.workloadId||s.environment!==c.environment||s.releaseDigest!==c.releaseDigest||nodeId!==c.nodeId)throw new AttestationError("attestation_binding_mismatch",401);
    const statementTime=Date.parse(s.issuedAt||"");if(!Number.isFinite(statementTime)||Math.abs(now-statementTime)>CLOCK_SKEW)throw new AttestationError("attestation_timestamp_invalid",401);
    const key=await store.getActiveNodeKey({nodeId,keyId});
    if(!key||key.status!=="active"||key.algorithm!=="Ed25519"||key.nodeId!==nodeId||key.keyId!==keyId||typeof key.publicKeyPem!=="string")throw new AttestationError("active_node_key_required",401);
    const signature=signatureBytes(input.signature);
    let valid=false;try{valid=crypto.verify(null,Buffer.from(json(s)),key.publicKeyPem,signature);}catch{}
    if(!valid)throw new AttestationError("signature_verification_failed",401);
    if(typeof key.fingerprint!=="string"||!FINGERPRINT.test(key.fingerprint))throw new AttestationError("active_node_key_fingerprint_invalid",401);
    if(!s.evidence||s.evidence.health_verified!==true||s.evidence.security_verified!==true)throw new AttestationError("independent_attestation_evidence_required",401);
    const verifiedAt=new Date(now).toISOString(),attestation={contract:CONTRACT,challengeId,nodeId,keyId,keyFingerprint:key.fingerprint,workloadId:s.workloadId,environment:s.environment,releaseDigest:s.releaseDigest,nonce:s.nonce,evidence:canonical(s.evidence),statementDigest:crypto.createHash("sha256").update(json(s)).digest("hex"),statement:canonical(s),verifiedAt};
    // Must be a single durable DB transaction/CAS: consume only if unused+unexpired and insert evidence atomically.
    if(await store.consumeChallengeAndRecordAttestation({challengeId,nonce:c.nonce,consumedAt:verifiedAt,attestation})!==true)throw new AttestationError("challenge_replayed_or_raced",409);
    return {ok:true,...attestation};
  }
  return Object.freeze({issueChallenge,verifyAndRecord});
}
export const nodeAttestationContracts=Object.freeze({challenge:CHALLENGE,attestation:CONTRACT,maxTtlMs:MAX_TTL});
