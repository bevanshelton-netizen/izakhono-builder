import { createPublicKey, createHash, timingSafeEqual, verify as verifySignature } from 'node:crypto';

function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object' || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new TypeError('evidence_value_not_canonical');
  }
  const result = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) throw new TypeError('evidence_undefined_value');
    result[key] = canonical(value[key]);
  }
  return result;
}
export function canonicalizeProviderEvidence(envelope) {
  const { signature, ...signed } = envelope || {};
  return JSON.stringify(canonical(signed));
}
function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
function timingSafeTextEqual(a,b) {
  const left=Buffer.from(String(a||'')); const right=Buffer.from(String(b||''));
  return left.length===right.length && left.length>0 && timingSafeEqual(left,right);
}

export function createHttpNodeEvidenceProvider({
  endpoint=process.env.NODE01_EVIDENCE_PROVIDER_URL,
  token=process.env.NODE01_EVIDENCE_PROVIDER_TOKEN,
  providerId=process.env.NODE01_EVIDENCE_PROVIDER_ID,
  publicKeyPem=process.env.NODE01_EVIDENCE_PROVIDER_PUBLIC_KEY_PEM,
  fetchImpl=globalThis.fetch,
  clock=()=>Date.now(),
  timeoutMs=5000,
  maxEvidenceAgeMs=30_000
}={}) {
  const url=String(endpoint||'').trim();
  const bearer=String(token||'').trim();
  const id=String(providerId||'').trim();
  const pem=String(publicKeyPem||'').trim();
  let publicKey=null;
  let configurationError=null;
  try {
    if(!url || !bearer || !id || !pem || typeof fetchImpl!=='function') throw new Error('evidence_provider_configuration_incomplete');
    const parsed=new URL(url);
    if(parsed.protocol!=='https:') throw new Error('evidence_provider_https_required');
    if(parsed.username || parsed.password) throw new Error('evidence_provider_url_credentials_forbidden');
    publicKey=createPublicKey(pem);
    if(publicKey.asymmetricKeyType!=='ed25519') throw new Error('evidence_provider_key_must_be_ed25519');
  } catch(error) {
    configurationError=error.message||'evidence_provider_configuration_invalid';
  }
  return {
    contract:{provider_id:id||null,configured:!configurationError,transport:'https',signature_algorithm:'Ed25519',max_evidence_age_ms:maxEvidenceAgeMs},
    async verify({statement,challenge}={}) {
      if(configurationError || !publicKey) return {ok:false,reason:configurationError||'evidence_provider_not_configured'};
      let response;
      try {
        response=await fetchImpl(url,{
          method:'POST',
          redirect:'error',
          headers:{authorization:'Bearer '+bearer,'content-type':'application/json',accept:'application/json'},
          body:JSON.stringify({
            protocol_version:1,
            challenge_id:challenge.challenge_id,
            nonce:challenge.nonce,
            node_id:challenge.node_id,
            workload_id:challenge.workload_id,
            environment:challenge.environment,
            release_digest:challenge.release_digest,
            attested_statement_digest:sha256(JSON.stringify(canonical(statement)))
          }),
          signal:AbortSignal.timeout(Math.min(Math.max(timeoutMs,1000),10000))
        });
      } catch {
        return {ok:false,reason:'independent_evidence_provider_unreachable'};
      }
      if(!response.ok) return {ok:false,reason:'independent_evidence_provider_rejected_request'};
      let envelope;
      try {
        const raw=await response.text();
        if(raw.length>32_768) return {ok:false,reason:'independent_evidence_response_too_large'};
        envelope=JSON.parse(raw);
      } catch {
        return {ok:false,reason:'independent_evidence_response_invalid'};
      }
      const signature=String(envelope?.signature||'');
      if(!/^[A-Za-z0-9_-]{86}$/.test(signature)) return {ok:false,reason:'independent_evidence_signature_encoding_invalid'};
      let signatureValid=false;
      try {
        signatureValid=verifySignature(null,Buffer.from(canonicalizeProviderEvidence(envelope),'utf8'),publicKey,Buffer.from(signature,'base64url'));
      } catch {
        return {ok:false,reason:'independent_evidence_signature_invalid'};
      }
      if(!signatureValid) return {ok:false,reason:'independent_evidence_signature_invalid'};
      if(envelope.protocol_version!==1) return {ok:false,reason:'independent_evidence_protocol_version_unsupported'};
      if(!timingSafeTextEqual(envelope.provider_id,id)) return {ok:false,reason:'independent_evidence_provider_identity_mismatch'};
      const now=clock(), issued=Date.parse(envelope.issued_at||''), expires=Date.parse(envelope.expires_at||'');
      if(!Number.isFinite(issued)||!Number.isFinite(expires)||issued>now+3000||issued<now-maxEvidenceAgeMs||expires<=now||expires<=issued||expires>issued+60_000) {
        return {ok:false,reason:'independent_evidence_freshness_invalid'};
      }
      const expected={
        challenge_id:challenge.challenge_id,nonce:challenge.nonce,node_id:challenge.node_id,
        workload_id:challenge.workload_id,environment:challenge.environment,release_digest:challenge.release_digest
      };
      for(const [field,value] of Object.entries(expected)) {
        if(!timingSafeTextEqual(envelope[field],value)) return {ok:false,reason:'independent_evidence_binding_mismatch'};
      }
      const statementDigest=sha256(JSON.stringify(canonical(statement)));
      if(!timingSafeTextEqual(envelope.attested_statement_digest,statementDigest)) {
        return {ok:false,reason:'independent_evidence_statement_digest_mismatch'};
      }
      if(typeof envelope.evidence_id!=='string'||envelope.evidence_id.length<8||envelope.evidence_id.length>200) {
        return {ok:false,reason:'independent_evidence_reference_invalid'};
      }
      if(envelope.health_verified!==true||envelope.security_verified!==true) {
        return {ok:false,reason:'independent_health_and_security_evidence_required'};
      }
      return {
        ok:true,health_verified:true,security_verified:true,
        evidence_reference:envelope.evidence_id,
        verifier:id,
        provider_evidence_digest:sha256(canonicalizeProviderEvidence(envelope))
      };
    }
  };
}
