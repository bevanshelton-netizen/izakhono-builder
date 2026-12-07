import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createHttpNodeEvidenceProvider, canonicalizeProviderEvidence } from './services/http-node-evidence-provider.mjs';

const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const publicKeyPem=publicKey.export({type:'spki',format:'pem'});
let now=Date.now();
let mode='valid';
let requestPayload;
const base={
  protocol_version:1,provider_id:'owned-evidence-agent',
  attested_statement_digest:null,
  evidence_id:'evidence-record-0001',
  challenge_id:'challenge-0001',nonce:'nonce-0001',
  node_id:'NODE01',workload_id:'izakhono-one',environment:'staging',
  release_digest:'sha256:'+'a'.repeat(64),
  issued_at:new Date(now).toISOString(),expires_at:new Date(now+20_000).toISOString(),
  health_verified:true,security_verified:true
};
function makeEnvelope(){
 const envelope={...base,attested_statement_digest:requestPayload?.attested_statement_digest};
 if(mode==='wrong-provider')envelope.provider_id='untrusted-provider';
 if(mode==='wrong-version')envelope.protocol_version=2;
 if(mode==='inverted-window'){envelope.issued_at=new Date(now+2000).toISOString();envelope.expires_at=new Date(now+1000).toISOString();}
 if(mode==='wrong-node')envelope.node_id='NODE02';
 if(mode==='wrong-statement')envelope.attested_statement_digest='0'.repeat(64);
 if(mode==='expired')envelope.expires_at=new Date(now-1000).toISOString();
 if(mode==='old')envelope.issued_at=new Date(now-60_000).toISOString();
 if(mode==='unhealthy')envelope.health_verified=false;
 if(mode==='insecure')envelope.security_verified=false;
 const signature=sign(null,Buffer.from(canonicalizeProviderEvidence(envelope),'utf8'),privateKey).toString('base64url');
 return {...envelope,signature};
}
const provider=createHttpNodeEvidenceProvider({
 endpoint:'https://evidence.owned.example/v1/verify',token:'test-token',
 providerId:'owned-evidence-agent',publicKeyPem,clock:()=>now,
 fetchImpl:async(url,options)=>{
   assert.equal(url,'https://evidence.owned.example/v1/verify');
   assert.equal(options.method,'POST');
   assert.equal(options.redirect,'error');
   assert.equal(options.headers.authorization,'Bearer test-token');
   requestPayload=JSON.parse(options.body);
   return {ok:true,status:200,text:async()=>JSON.stringify(makeEnvelope())};
 }
});
const statement={
 protocol_version:1,algorithm:'Ed25519',challenge_id:'challenge-0001',nonce:'nonce-0001',
 node_id:'NODE01',workload_id:'izakhono-one',environment:'staging',
 release_digest:'sha256:'+'a'.repeat(64),created_at:new Date(now).toISOString()
};
const challenge={
 challenge_id:'challenge-0001',nonce:'nonce-0001',node_id:'NODE01',
 workload_id:'izakhono-one',environment:'staging',release_digest:'sha256:'+'a'.repeat(64)
};
let result=await provider.verify({statement,challenge});
assert.equal(result.ok,true);
assert.equal(result.health_verified,true);
assert.equal(result.security_verified,true);
assert.equal(result.verifier,'owned-evidence-agent');
assert.equal(result.provider_evidence_digest.length,64);
assert.equal(requestPayload.challenge_id,challenge.challenge_id);
assert.equal(requestPayload.attested_statement_digest.length,64);

for(const scenario of ['wrong-provider','wrong-version','wrong-node','wrong-statement','expired','old','inverted-window','unhealthy','insecure']){
 mode=scenario;
 result=await provider.verify({statement,challenge});
 assert.equal(result.ok,false,scenario);
}
const badSignature=createHttpNodeEvidenceProvider({
 endpoint:'https://evidence.owned.example/v1/verify',token:'test-token',
 providerId:'owned-evidence-agent',publicKeyPem,
 fetchImpl:async()=>({ok:true,status:200,text:async()=>JSON.stringify({...makeEnvelope(),signature:'A'.repeat(86)})})
});
result=await badSignature.verify({statement,challenge});
assert.equal(result.ok,false);
assert.equal(result.reason,'independent_evidence_signature_invalid');
const incomplete=createHttpNodeEvidenceProvider({endpoint:'',token:'',providerId:'',publicKeyPem:''});
result=await incomplete.verify({statement,challenge});
assert.equal(result.ok,false);
assert.equal(result.reason,'evidence_provider_configuration_incomplete');
const http=createHttpNodeEvidenceProvider({endpoint:'http://evidence.owned.example',token:'x',providerId:'x',publicKeyPem});
assert.equal(http.contract.configured,false);
const credentialUrl=createHttpNodeEvidenceProvider({endpoint:'https://user:pass@evidence.owned.example',token:'x',providerId:'x',publicKeyPem});
assert.equal(credentialUrl.contract.configured,false);
const oversized=createHttpNodeEvidenceProvider({
 endpoint:'https://evidence.owned.example/v1/verify',token:'test-token',providerId:'owned-evidence-agent',publicKeyPem,
 fetchImpl:async()=>({ok:true,status:200,text:async()=>'x'.repeat(32769)})
});
result=await oversized.verify({statement,challenge});
assert.equal(result.ok,false);
assert.equal(result.reason,'independent_evidence_response_too_large');
const unreachable=createHttpNodeEvidenceProvider({
 endpoint:'https://evidence.owned.example/v1/verify',token:'test-token',providerId:'owned-evidence-agent',publicKeyPem,
 fetchImpl:async()=>{throw new Error('network down');}
});
result=await unreachable.verify({statement,challenge});
assert.equal(result.ok,false);
assert.equal(result.reason,'independent_evidence_provider_unreachable');
console.log('NODE01 signed independent evidence provider tests: PASS');
