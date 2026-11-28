import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { canonicalize, validateBuildRequest, verifyBuildResult } from './build-contract.mjs';
import { authorizeBuildRequest as authorizeBuildCapability, verifyBuildAuthorization, redeemBuildAuthorization } from './authorization-broker.mjs';
import { verifyBuildEvidence } from './build-evidence.mjs';
import { verifySourcePolicyManifest } from './source-policy.mjs';
import { createAuthorizationBrokerServer } from './authorization-broker-http.mjs';
import { authorizeBuildRequest } from './build-authorizer.mjs';

const now = Date.parse('2026-11-28T15:00:00.000Z');
const policy = {
  projects: ['IZK-HOST-001'],
  repositories: ['github:bevanshelton-netizen/izakhono-builder'],
  sourcePolicyBindings: [{id:'source-pinned-v1',digest:'sha256:'+'c'.repeat(64)}],
  networkPolicies: ['network-none-v1'],
  artifactPolicies: ['oci-private-v1'],
  profiles: ['node-web-v1','static-site-v1'],
  resourceClasses: ['build-small','build-medium']
};
const request = () => ({
  schema_version: 'izakhono.host.build-request.v1',
  request_id: 'req_12345678',
  project_id: 'IZK-HOST-001',
  source_repository_id: 'github:bevanshelton-netizen/izakhono-builder',
  source_commit_sha: 'a'.repeat(40),
  manifest_digest: 'sha256:' + 'b'.repeat(64),
  build_profile: 'node-web-v1',
  resource_class: 'build-small',
  source_policy_id: 'source-pinned-v1',
  source_policy_digest: 'sha256:' + 'c'.repeat(64),
  network_policy_id: 'network-none-v1',
  artifact_policy_id: 'oci-private-v1',
  requested_by: 'owner',
  expires_at: new Date(now + 5 * 60_000).toISOString()
});
const keys = crypto.generateKeyPairSync('ed25519');
const signed = (overrides = {}) => {
  const value = {
    schema_version: 'izakhono.host.build-result.v1',
    request_id: 'req_12345678',
    project_id: 'IZK-HOST-001',
    source_commit_sha: 'a'.repeat(40),
    manifest_digest: 'sha256:' + 'b'.repeat(64),
    status: 'completed',
    artifact: {
      media_type: 'application/vnd.oci.image.manifest.v1+json',
      digest: 'sha256:' + 'c'.repeat(64),
      reference: 'registry://host/builds/app@sha256:' + 'c'.repeat(64)
    },
    evidence: {
      sbom_reference: 'evidence://builds/req_12345678/sbom',
      provenance_reference: 'evidence://builds/req_12345678/provenance'
    },
    completed_at: new Date(now).toISOString(),
    signer_key_id: 'host-ed25519-v1',
    ...overrides
  };
  const unsigned = { ...value };
  const signature = crypto.sign(null, Buffer.from(canonicalize(unsigned)), keys.privateKey).toString('base64');
  return { ...unsigned, signature };
};
const expected = { request_id:'req_12345678', project_id:'IZK-HOST-001', source_commit_sha:'a'.repeat(40), manifest_digest:'sha256:'+'b'.repeat(64) };
const publicKeys = { 'host-ed25519-v1': keys.publicKey };

test('accepts a valid, allowlisted immutable build request', () => {
  assert.equal(validateBuildRequest(request(), policy, now).ok, true);
});
test('rejects unknown request properties and command injection fields', () => {
  assert.equal(validateBuildRequest({ ...request(), command:'npm install' }, policy, now).code, 'UNKNOWN_PROPERTY');
});
test('rejects mutable or malformed source references', () => {
  assert.equal(validateBuildRequest({ ...request(), source_commit_sha:'main' }, policy, now).code, 'SOURCE_SHA');
});
test('rejects expired requests and excessive authorization lifetime', () => {
  assert.equal(validateBuildRequest({ ...request(), expires_at:new Date(now).toISOString() }, policy, now).code, 'EXPIRED');
  assert.equal(validateBuildRequest({ ...request(), expires_at:new Date(now + 16*60_000).toISOString() }, policy, now).code, 'EXPIRY_TOO_LONG');
});
test('rejects projects, repositories, profiles and policies outside the allowlist', () => {
  assert.equal(validateBuildRequest({ ...request(), project_id:'IZK-OTHER-001' }, policy, now).code, 'PROJECT_DENIED');
  assert.equal(validateBuildRequest({ ...request(), source_repository_id:'github:attacker/repo' }, policy, now).code, 'REPOSITORY_DENIED');
  assert.equal(validateBuildRequest({ ...request(), build_profile:'arbitrary-shell-v1' }, policy, now).code, 'BUILD_PROFILE');
  assert.equal(validateBuildRequest({ ...request(), resource_class:'unlimited' }, policy, now).code, 'RESOURCE_CLASS');
  assert.equal(validateBuildRequest({ ...request(), source_policy_id:'source-unreviewed-v1' }, policy, now).code, 'SOURCE_POLICY_BINDING_DENIED');
  assert.equal(validateBuildRequest({ ...request(), source_policy_digest:'sha256:'+'d'.repeat(64) }, policy, now).code, 'SOURCE_POLICY_BINDING_DENIED');
});
test('fails closed when authorization policy is unavailable', () => {
  assert.equal(validateBuildRequest(request(), null, now).code, 'POLICY_UNAVAILABLE');
});
test('verifies a signed result bound to the exact request', () => {
  assert.equal(verifyBuildResult(signed(), publicKeys, expected, now).ok, true);
});
test('rejects a tampered result signature', () => {
  const value = signed(); value.completed_at = new Date(now + 1000).toISOString();
  assert.equal(verifyBuildResult(value, publicKeys, expected, now).code, 'SIGNATURE_INVALID');
});
test('rejects a result bound to a different source commit', () => {
  assert.equal(verifyBuildResult(signed(), publicKeys, { ...expected, source_commit_sha:'f'.repeat(40) }, now).code, 'BINDING_MISMATCH');
});
test('rejects undeclared nested artifact properties', () => {
  assert.equal(verifyBuildResult(signed({ artifact:{...signed().artifact, command:'run'} }), publicKeys, expected, now).code, 'UNKNOWN_NESTED_PROPERTY');
});
test('accepts signed failures without fabricating artifacts', () => {
  const failure = signed({ status:'failed', artifact:undefined, evidence:undefined, failure:{code:'BUILD_FAILED',message:'Build failed safely'} });
  assert.equal(verifyBuildResult(failure, publicKeys, expected, now).ok, true);
});
test('rejects failed results that claim an artifact', () => {
  const value = signed({ status:'failed', failure:{code:'BUILD_FAILED',message:'failed'} });
  assert.equal(verifyBuildResult(value, publicKeys, expected, now).code, 'FAILURE_EVIDENCE');
});

test('persists a new authorized request and emits an audit event', () => {
  const state = { build_requests:[] }; const events=[];
  const result = authorizeBuildRequest(state,request(),policy,{now,audit:(...event)=>events.push(event)});
  assert.equal(result.status,201);
  assert.equal(result.body.execution_started,false);
  assert.equal(state.build_requests.length,1);
  assert.equal(state.build_requests[0].source_policy_id,'source-pinned-v1');
  assert.equal(state.build_requests[0].source_policy_digest,'sha256:'+'c'.repeat(64));
  assert.equal(events[0][0],'build.request_authorized');
  assert.equal(events[0][2].source_policy_digest,'sha256:'+'c'.repeat(64));
});
test('returns the same authorization for an identical idempotent replay', () => {
  const state = { build_requests:[] };
  const first = authorizeBuildRequest(state,request(),policy,{now});
  const second = authorizeBuildRequest(state,request(),policy,{now});
  assert.equal(first.status,201);
  assert.equal(second.status,200);
  assert.equal(second.body.idempotent_replay,true);
  assert.equal(second.body.authorization.source_policy_digest,'sha256:'+'c'.repeat(64));
  assert.equal(state.build_requests.length,1);
});
test('rejects reuse of a request ID with different content', () => {
  const state = { build_requests:[] };
  authorizeBuildRequest(state,request(),policy,{now});
  const changed = request(); changed.source_commit_sha='f'.repeat(40);
  const result = authorizeBuildRequest(state,changed,policy,{now});
  assert.equal(result.status,409);
  assert.equal(result.body.code,'IDEMPOTENCY_CONFLICT');
  assert.equal(state.build_requests.length,1);
});
test('fails closed when project policy denies the request', () => {
  const result = authorizeBuildRequest({build_requests:[]},request(),{...policy,projects:[]},{now});
  assert.equal(result.status,403);
  assert.equal(result.body.code,'PROJECT_DENIED');
});
test('enforces the persisted authorization history cap', () => {
  const state = {build_requests:Array.from({length:5000},(_,i)=>({request_id:'old_'+String(i).padStart(8,'0')}))};
  const result = authorizeBuildRequest(state,request(),policy,{now});
  assert.equal(result.status,429);
  assert.equal(state.build_requests.length,5000);
});

test('rejects malformed optional policy lists rather than substring matching', () => {
  assert.equal(validateBuildRequest(request(),{...policy,profiles:'node-web-v1'},now).code,'POLICY_INVALID');
});
test('rejects signed results completed after authorization expiry', () => {
  const expired = { ...expected, expires_at:new Date(now - 1000).toISOString() };
  assert.equal(verifyBuildResult(signed(),publicKeys,expired,now).code,'AUTHORIZATION_EXPIRED');
});

test('broker issues short-lived request-bound capability and enforces single-use redemption', async () => {
  const pair=crypto.generateKeyPairSync('ed25519');
  const state={requests:new Set(),jtis:new Set(),audit:[]};
  const store={
    async authorizeOnce(id,record,event){if(state.requests.has(id))return false;state.requests.add(id);state.audit.push(event);return true},
    async consumeJti(jti,expiresAt,event){if(state.jtis.has(jti))return false;state.jtis.add(jti);state.audit.push(event);return true}
  };
  const issued=await authorizeBuildCapability(request(),{policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,now,tokenTtlMs:60_000});
  assert.equal(issued.ok,true);
  const trusted={'broker-key-v1':pair.publicKey};
  const binding={key_id:'broker-key-v1',request_id:'req_12345678',project_id:'IZK-HOST-001',source_repository_id:'github:bevanshelton-netizen/izakhono-builder',source_commit_sha:'a'.repeat(40),manifest_digest:'sha256:'+'b'.repeat(64),build_profile:'node-web-v1',resource_class:'build-small',source_policy_id:'source-pinned-v1',source_policy_digest:'sha256:'+'c'.repeat(64),network_policy_id:'network-none-v1',artifact_policy_id:'oci-private-v1',expires_at:request().expires_at};
  assert.equal(verifyBuildAuthorization(issued.token,trusted,binding,now).ok,true);
  assert.equal((await redeemBuildAuthorization(issued.token,trusted,binding,store,now)).ok,true);
  assert.equal((await redeemBuildAuthorization(issued.token,trusted,binding,store,now)).code,'TOKEN_REPLAY');
  assert.equal(state.audit.length,2);
});
test('broker fails closed when durable store is unavailable or request is replayed', async () => {
  const pair=crypto.generateKeyPairSync('ed25519');
  assert.equal((await authorizeBuildCapability(request(),{policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store:null,now})).code,'BROKER_NOT_CONFIGURED');
  const store={async authorizeOnce(){return false}};
  assert.equal((await authorizeBuildCapability(request(),{policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,now})).code,'REPLAY');
});
test('executor rejects a capability when source-policy ID differs',async()=>{
  const pair=crypto.generateKeyPairSync('ed25519');
  const store={async authorizeOnce(){return true},async consumeJti(){return true}};
  const issued=await authorizeBuildCapability(request(),{policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,now});
  const binding={key_id:'broker-key-v1',request_id:'req_12345678',project_id:'IZK-HOST-001',source_repository_id:'github:bevanshelton-netizen/izakhono-builder',source_commit_sha:'a'.repeat(40),manifest_digest:'sha256:'+'b'.repeat(64),build_profile:'node-web-v1',resource_class:'build-small',source_policy_id:'source-unreviewed-v1',source_policy_digest:'sha256:'+'c'.repeat(64),network_policy_id:'network-none-v1',artifact_policy_id:'oci-private-v1',expires_at:request().expires_at};
  assert.equal(verifyBuildAuthorization(issued.token,{'broker-key-v1':pair.publicKey},binding,now).code,'TOKEN_BINDING');
});
test('executor rejects a capability when source-policy digest differs',async()=>{
  const pair=crypto.generateKeyPairSync('ed25519');
  const store={async authorizeOnce(){return true},async consumeJti(){return true}};
  const issued=await authorizeBuildCapability(request(),{policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,now});
  const binding={key_id:'broker-key-v1',request_id:'req_12345678',project_id:'IZK-HOST-001',source_repository_id:'github:bevanshelton-netizen/izakhono-builder',source_commit_sha:'a'.repeat(40),manifest_digest:'sha256:'+'b'.repeat(64),build_profile:'node-web-v1',resource_class:'build-small',source_policy_id:'source-pinned-v1',source_policy_digest:'sha256:'+'d'.repeat(64),network_policy_id:'network-none-v1',artifact_policy_id:'oci-private-v1',expires_at:request().expires_at};
  assert.equal(verifyBuildAuthorization(issued.token,{'broker-key-v1':pair.publicKey},binding,now).code,'TOKEN_BINDING');
});
test('executor rejects a capability with a different project/source binding', async () => {
  const pair=crypto.generateKeyPairSync('ed25519');
  const store={async authorizeOnce(){return true},async consumeJti(){return true}};
  const issued=await authorizeBuildCapability(request(),{policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,now});
  const binding={key_id:'broker-key-v1',request_id:'req_12345678',project_id:'IZK-OTHER-001',source_repository_id:'github:bevanshelton-netizen/izakhono-builder',source_commit_sha:'a'.repeat(40),manifest_digest:'sha256:'+'b'.repeat(64),build_profile:'node-web-v1',resource_class:'build-small',source_policy_id:'source-pinned-v1',source_policy_digest:'sha256:'+'c'.repeat(64),network_policy_id:'network-none-v1',artifact_policy_id:'oci-private-v1',expires_at:request().expires_at};
  assert.equal((await redeemBuildAuthorization(issued.token,{'broker-key-v1':pair.publicKey},binding,store,now)).code,'TOKEN_BINDING');
});

function evidenceFixture() {
  const pair=crypto.generateKeyPairSync('ed25519');
  const manifest=Buffer.from(JSON.stringify({
    schemaVersion:2,
    mediaType:'application/vnd.oci.image.manifest.v1+json',
    config:{mediaType:'application/vnd.oci.image.config.v1+json',digest:'sha256:'+'1'.repeat(64),size:128},
    layers:[]
  }));
  const artifactDigest='sha256:'+crypto.createHash('sha256').update(manifest).digest('hex');
  const sbom=Buffer.from(JSON.stringify({spdxVersion:'SPDX-2.3',dataLicense:'CC0-1.0',SPDXID:'SPDXRef-DOCUMENT',name:'IZAKHONO test artifact',documentNamespace:'https://izakhono.local/spdx/test',packages:[]}));
  const statement={
    _type:'https://in-toto.io/Statement/v1',
    subject:[{name:'oci-image-manifest',digest:{sha256:artifactDigest.slice(7)}},{name:'sbom',digest:{sha256:crypto.createHash('sha256').update(sbom).digest('hex')}}],
    predicateType:'https://slsa.dev/provenance/v1',
    predicate:{
      buildDefinition:{externalParameters:{source:{repository_id:'github:bevanshelton-netizen/izakhono-builder',commit_sha:'a'.repeat(40),manifest_digest:'sha256:'+'b'.repeat(64),build_profile:'node-web-v1',source_policy_id:'source-pinned-v1',source_policy_digest:'sha256:'+'c'.repeat(64)}}},
      runDetails:{builder:{id:'https://host.izakhono.local/buildkit'}}
    }
  };
  const signature=crypto.sign(null,Buffer.from(canonicalize(statement)),pair.privateKey).toString('base64');
  const provenance=Buffer.from(JSON.stringify({statement,signer_key_id:'provenance-key-v1',signature}));
  const expected={artifact_digest:artifactDigest,source_repository_id:'github:bevanshelton-netizen/izakhono-builder',source_commit_sha:'a'.repeat(40),manifest_digest:'sha256:'+'b'.repeat(64),build_profile:'node-web-v1',source_policy_id:'source-pinned-v1',source_policy_digest:'sha256:'+'c'.repeat(64)};
  return {pair,manifest,sbom,provenance,expected};
}
test('verifies OCI manifest digest, SPDX SBOM and signed source-bound provenance',()=>{
  const f=evidenceFixture();
  const result=verifyBuildEvidence({artifactManifest:f.manifest,sbomBytes:f.sbom,provenanceBytes:f.provenance},{'provenance-key-v1':f.pair.publicKey},f.expected);
  assert.equal(result.ok,true);
  assert.equal(result.sbom_format,'SPDX');
});
test('rejects an OCI manifest whose bytes do not match the expected digest',()=>{
  const f=evidenceFixture();
  const result=verifyBuildEvidence({artifactManifest:Buffer.from(f.manifest.toString()+' '),sbomBytes:f.sbom,provenanceBytes:f.provenance},{'provenance-key-v1':f.pair.publicKey},f.expected);
  assert.equal(result.code,'ARTIFACT_DIGEST');
});
test('rejects provenance tampering and source mismatch',()=>{
  const f=evidenceFixture();
  const tampered=JSON.parse(f.provenance.toString());tampered.statement.predicate.buildDefinition.externalParameters.source.commit_sha='f'.repeat(40);
  const tamperedBytes=Buffer.from(JSON.stringify(tampered));
  assert.equal(verifyBuildEvidence({artifactManifest:f.manifest,sbomBytes:f.sbom,provenanceBytes:tamperedBytes},{'provenance-key-v1':f.pair.publicKey},f.expected).code,'PROVENANCE_SIGNATURE');
  const valid=verifyBuildEvidence({artifactManifest:f.manifest,sbomBytes:f.sbom,provenanceBytes:f.provenance},{'provenance-key-v1':f.pair.publicKey},{...f.expected,source_commit_sha:'f'.repeat(40)});
  assert.equal(valid.code,'PROVENANCE_SOURCE');
});
test('rejects provenance created under a different source-policy digest',()=>{
  const f=evidenceFixture();
  assert.equal(verifyBuildEvidence({artifactManifest:f.manifest,sbomBytes:f.sbom,provenanceBytes:f.provenance},{'provenance-key-v1':f.pair.publicKey},{...f.expected,source_policy_digest:'sha256:'+'d'.repeat(64)}).code,'PROVENANCE_SOURCE');
});
test('rejects provenance created under a different source-policy ID',()=>{
  const f=evidenceFixture();
  assert.equal(verifyBuildEvidence({artifactManifest:f.manifest,sbomBytes:f.sbom,provenanceBytes:f.provenance},{'provenance-key-v1':f.pair.publicKey},{...f.expected,source_policy_id:'source-unreviewed-v1'}).code,'PROVENANCE_SOURCE');
});
test('rejects unsupported or malformed SBOM documents',()=>{
  const f=evidenceFixture();
  assert.equal(verifyBuildEvidence({artifactManifest:f.manifest,sbomBytes:Buffer.from('{"bomFormat":"unknown"}'),provenanceBytes:f.provenance},{'provenance-key-v1':f.pair.publicKey},f.expected).code,'SBOM_FORMAT');
});

test('loopback HTTP broker requires authentication and returns single-use capabilities',async()=>{
  const pair=crypto.generateKeyPairSync('ed25519');
  const used=new Set(),redeemed=new Set(),events=[];
  const store={
    async authorizeOnce(id,record,event){if(used.has(id))return false;used.add(id);events.push(event);return true},
    async consumeJti(jti){if(redeemed.has(jti))return false;redeemed.add(jti);return true}
  };
  const server=createAuthorizationBrokerServer({policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,adminToken:'test-only-broker-secret-with-more-than-32-characters'});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const address=server.address(),url='http://127.0.0.1:'+address.port;
  try{
    const health=await fetch(url+'/health');assert.equal(health.status,200);
    const payload={...request(),expires_at:new Date(Date.now()+4*60_000).toISOString()};
    const denied=await fetch(url+'/v1/authorize',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
    assert.equal(denied.status,401);
    const headers={'content-type':'application/json',authorization:'Bearer test-only-broker-secret-with-more-than-32-characters'};
    const accepted=await fetch(url+'/v1/authorize',{method:'POST',headers,body:JSON.stringify(payload)});
    const body=await accepted.json();assert.equal(accepted.status,201);assert.equal(body.ok,true);assert.ok(body.token);
    const replay=await fetch(url+'/v1/authorize',{method:'POST',headers,body:JSON.stringify(payload)});
    assert.equal(replay.status,409);
    assert.equal(events.length,1);
  }finally{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))}
});
test('HTTP broker rejects oversized request bodies before parsing',async()=>{
  const pair=crypto.generateKeyPairSync('ed25519');
  const store={async authorizeOnce(){return true}};
  const server=createAuthorizationBrokerServer({policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,adminToken:'test-only-broker-secret-with-more-than-32-characters'});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  try {
    const url='http://127.0.0.1:'+server.address().port+'/v1/authorize';
    const response=await fetch(url,{method:'POST',headers:{authorization:'Bearer test-only-broker-secret-with-more-than-32-characters','content-type':'application/json'},body:' '.repeat(65*1024)});
    assert.equal(response.status,413);
  } finally { await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
});
test('HTTP broker refuses non-loopback binding',()=>{
  const pair=crypto.generateKeyPairSync('ed25519');
  assert.throws(()=>createAuthorizationBrokerServer({policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store:{authorizeOnce(){}},adminToken:'a-strong-test-only-broker-secret-with-over-32-characters',host:'0.0.0.0'}),/loopback/);
});

test('executor rejects expired capabilities and untrusted signer keys',async()=>{
  const pair=crypto.generateKeyPairSync('ed25519');
  const store={async authorizeOnce(){return true},async consumeJti(){return true}};
  const issued=await authorizeBuildCapability(request(),{policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,now,tokenTtlMs:60_000});
  const binding={key_id:'broker-key-v1',request_id:'req_12345678',project_id:'IZK-HOST-001',source_repository_id:'github:bevanshelton-netizen/izakhono-builder',source_commit_sha:'a'.repeat(40),manifest_digest:'sha256:'+'b'.repeat(64),build_profile:'node-web-v1',resource_class:'build-small',network_policy_id:'network-none-v1',artifact_policy_id:'oci-private-v1',expires_at:request().expires_at};
  assert.equal(verifyBuildAuthorization(issued.token,{'broker-key-v1':pair.publicKey},binding,now+61_000).code,'TOKEN_EXPIRED');
  assert.equal(verifyBuildAuthorization(issued.token,{},binding,now).code,'VERIFIER_CONFIG');
});

test('HTTP broker rejects weak administrator tokens and non-Ed25519 keys',()=>{
  const pair=crypto.generateKeyPairSync('ed25519');
  const store={authorizeOnce(){}};
  assert.throws(()=>createAuthorizationBrokerServer({policy,privateKey:pair.privateKey,keyId:'broker-key-v1',store,adminToken:'short'}),/32-character/);
  const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
  assert.throws(()=>createAuthorizationBrokerServer({policy,privateKey:rsa.privateKey,keyId:'broker-key-v1',store,adminToken:'a-strong-test-only-broker-secret-with-over-32-characters'}),/Ed25519/);
});

test('rejects a substituted SBOM even when it is otherwise valid JSON',()=>{
  const f=evidenceFixture();
  const substituted=Buffer.from(JSON.stringify({spdxVersion:'SPDX-2.3',dataLicense:'CC0-1.0',SPDXID:'SPDXRef-DOCUMENT',name:'Different SBOM',documentNamespace:'https://izakhono.local/spdx/other',packages:[]}));
  assert.equal(verifyBuildEvidence({artifactManifest:f.manifest,sbomBytes:substituted,provenanceBytes:f.provenance},{'provenance-key-v1':f.pair.publicKey},f.expected).code,'PROVENANCE_SBOM');
});

test('rejects OCI artifact reference whose digest differs from signed digest',()=>{
  const value=signed();
  value.artifact.reference='registry://host/builds/app@sha256:'+'d'.repeat(64);
  const unsigned={...value};delete unsigned.signature;
  value.signature=crypto.sign(null,Buffer.from(canonicalize(unsigned)),keys.privateKey).toString('base64');
  assert.equal(verifyBuildResult(value,publicKeys,expected,now).code,'ARTIFACT');
});

function sourcePolicyFixture(overrides={}) {
  const policy={
    schema_version:'izakhono.host.source-policy.v1',
    policy_id:'source-pinned-v1',
    source_repository_id:'github:bevanshelton-netizen/izakhono-builder',
    build_profile:'node-web-v1',
    egress_hosts:['docker.io','downloads.example.com','github.com'],
    images:[{reference:'docker-image://docker.io/library/node:22-alpine',digest:'sha256:'+'1'.repeat(64)}],
    http_sources:[{url:'https://downloads.example.com/tool.tar.gz',checksum:'sha256:'+'2'.repeat(64)}],
    git_sources:[{repository_url:'https://github.com/example/library.git',commit_sha:'a'.repeat(40)}],
    ...overrides
  };
  const raw=Buffer.from(JSON.stringify(policy));
  const expected={source_policy_id:'source-pinned-v1',source_policy_digest:'sha256:'+crypto.createHash('sha256').update(raw).digest('hex'),source_repository_id:'github:bevanshelton-netizen/izakhono-builder',build_profile:'node-web-v1'};
  return {policy,raw,expected};
}
test('accepts an immutable source policy with exact registry, HTTPS checksum and Git commit pins',()=>{
  const f=sourcePolicyFixture();
  const result=verifySourcePolicyManifest(f.raw,f.expected);
  assert.equal(result.ok,true);
  assert.deepEqual(result.counts,{images:1,http_sources:1,git_sources:1});
});
test('rejects source policy bytes that differ from the authorized digest',()=>{
  const f=sourcePolicyFixture();
  assert.equal(verifySourcePolicyManifest(Buffer.from(f.raw.toString()+' '),f.expected).code,'SOURCE_POLICY_DIGEST_MISMATCH');
});
test('rejects source policy references outside the exact egress allowlist',()=>{
  const f=sourcePolicyFixture({http_sources:[{url:'https://untrusted.example.net/tool.tar.gz',checksum:'sha256:'+'2'.repeat(64)}]});
  const expected={...f.expected,source_policy_digest:'sha256:'+crypto.createHash('sha256').update(f.raw).digest('hex')};
  assert.equal(verifySourcePolicyManifest(f.raw,expected).code,'SOURCE_POLICY_EGRESS');
});
test('rejects mutable Git branches, wildcard hosts and unknown policy properties',()=>{
  const git=sourcePolicyFixture({git_sources:[{repository_url:'https://github.com/example/library.git',commit_sha:'main'}]});
  assert.equal(verifySourcePolicyManifest(git.raw,git.expected).code,'SOURCE_POLICY_GIT');
  const wildcard=sourcePolicyFixture({egress_hosts:['*.example.com']});
  assert.equal(verifySourcePolicyManifest(wildcard.raw,wildcard.expected).code,'SOURCE_POLICY_HOSTS');
  const unknown=sourcePolicyFixture({shell:'npm install'});
  assert.equal(verifySourcePolicyManifest(unknown.raw,unknown.expected).code,'SOURCE_POLICY_SHAPE');
});
test('rejects source URLs with query parameters or mutable image locator syntax',()=>{
  const image=sourcePolicyFixture({images:[{reference:'docker-image://docker.io/library/node:22-alpine?redirect=1',digest:'sha256:'+'1'.repeat(64)}]});
  assert.equal(verifySourcePolicyManifest(image.raw,image.expected).code,'SOURCE_POLICY_EGRESS');
  const http=sourcePolicyFixture({http_sources:[{url:'https://downloads.example.com/tool.tar.gz?token=secret',checksum:'sha256:'+'2'.repeat(64)}]});
  assert.equal(verifySourcePolicyManifest(http.raw,http.expected).code,'SOURCE_POLICY_HTTP');
});
test('rejects source policies bound to a different repository or build profile',()=>{
  const f=sourcePolicyFixture();
  assert.equal(verifySourcePolicyManifest(f.raw,{...f.expected,source_repository_id:'github:other/repo'}).code,'SOURCE_POLICY_BINDING');
  assert.equal(verifySourcePolicyManifest(f.raw,{...f.expected,build_profile:'static-site-v1'}).code,'SOURCE_POLICY_BINDING');
});
