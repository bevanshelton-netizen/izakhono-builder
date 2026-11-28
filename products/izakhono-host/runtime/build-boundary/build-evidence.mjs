import crypto from 'node:crypto';
import { canonicalize } from './build-contract.mjs';

const OCI_MEDIA_TYPE='application/vnd.oci.image.manifest.v1+json';
const MAX_ARTIFACT_BYTES=4*1024*1024;
const MAX_SBOM_BYTES=8*1024*1024;
const MAX_PROVENANCE_BYTES=512*1024;
const fail=(code,message)=>({ok:false,code,message});
const bytes=value=>Buffer.isBuffer(value)?value:Buffer.from(value??'');
const digest=value=>'sha256:'+crypto.createHash('sha256').update(value).digest('hex');

function parseJson(value,label,maxBytes) {
  const raw=bytes(value);
  if(!raw.length||raw.length>maxBytes)return {error:fail(label+'_SIZE',label+' is empty or exceeds the permitted size')};
  try{return {value:JSON.parse(raw.toString('utf8'))}}catch{return {error:fail(label+'_JSON',label+' is not valid JSON')}}
}

function validSbom(sbom) {
  if(!sbom||typeof sbom!=='object'||Array.isArray(sbom))return false;
  if(typeof sbom.spdxVersion==='string')return /^SPDX-2\.[0-9]+$/.test(sbom.spdxVersion)&&sbom.dataLicense==='CC0-1.0'&&sbom.SPDXID==='SPDXRef-DOCUMENT'&&typeof sbom.name==='string'&&typeof sbom.documentNamespace==='string'&&Array.isArray(sbom.packages);
  if(sbom.bomFormat==='CycloneDX')return ['1.5','1.6'].includes(sbom.specVersion)&&Number.isInteger(sbom.version)&&sbom.version>=1&&Array.isArray(sbom.components);
  return false;
}

export function verifyBuildEvidence({artifactManifest,sbomBytes,provenanceBytes},publicKeys,expected) {
  const manifestRaw=bytes(artifactManifest);
  if(!manifestRaw.length||manifestRaw.length>MAX_ARTIFACT_BYTES)return fail('ARTIFACT_SIZE','OCI manifest is empty or exceeds the permitted size');
  const manifestParsed=parseJson(manifestRaw,'ARTIFACT_MANIFEST',MAX_ARTIFACT_BYTES);
  if(manifestParsed.error)return manifestParsed.error;
  const manifest=manifestParsed.value;
  const descriptorValid=value=>value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.mediaType==='string'&&/^[-A-Za-z0-9.+/]+$/.test(value.mediaType)&&typeof value.digest==='string'&&/^sha256:[a-f0-9]{64}$/.test(value.digest)&&Number.isSafeInteger(value.size)&&value.size>=0&&!('urls' in value);
  if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)||manifest.schemaVersion!==2||manifest.mediaType!==OCI_MEDIA_TYPE||!descriptorValid(manifest.config)||!Array.isArray(manifest.layers)||manifest.layers.some(layer=>!descriptorValid(layer)))return fail('OCI_MANIFEST','Artifact is not a valid OCI image manifest with local digest-addressed descriptors');
  const artifactDigest=digest(manifestRaw);
  if(artifactDigest!==expected?.artifact_digest)return fail('ARTIFACT_DIGEST','OCI manifest digest does not match the signed build result');

  const sbomParsed=parseJson(sbomBytes,'SBOM',MAX_SBOM_BYTES);
  if(sbomParsed.error)return sbomParsed.error;
  if(!validSbom(sbomParsed.value))return fail('SBOM_FORMAT','SBOM must be a minimally valid SPDX 2.x or CycloneDX 1.5/1.6 document');
  const sbomDigest=digest(bytes(sbomBytes));

  const provenanceParsed=parseJson(provenanceBytes,'PROVENANCE',MAX_PROVENANCE_BYTES);
  if(provenanceParsed.error)return provenanceParsed.error;
  const envelope=provenanceParsed.value;
  if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||!envelope.statement||typeof envelope.statement!=='object'||Array.isArray(envelope.statement)||typeof envelope.signer_key_id!=='string'||envelope.signer_key_id.length<3||envelope.signer_key_id.length>160||typeof envelope.signature!=='string'||Object.keys(envelope).some(k=>!['statement','signer_key_id','signature'].includes(k)))return fail('PROVENANCE_ENVELOPE','Provenance envelope is malformed');
  const key=publicKeys?.[envelope.signer_key_id];
  if(!key)return fail('PROVENANCE_KEY','Provenance signer is not trusted');
  let signature;
  try{signature=Buffer.from(envelope.signature,'base64')}catch{return fail('PROVENANCE_SIGNATURE_ENCODING','Provenance signature is invalid')};
  if(!signature.length||signature.toString('base64')!==envelope.signature)return fail('PROVENANCE_SIGNATURE_ENCODING','Provenance signature must be canonical base64');
  let valid=false;
  try{valid=crypto.verify(null,Buffer.from(canonicalize(envelope.statement)),key,signature)}catch{valid=false};
  if(!valid)return fail('PROVENANCE_SIGNATURE','Provenance signature verification failed');

  const statement=envelope.statement;
  if(!statement||typeof statement!=='object'||Array.isArray(statement)||statement._type!=='https://in-toto.io/Statement/v1'||statement.predicateType!=='https://slsa.dev/provenance/v1'||!Array.isArray(statement.subject)||statement.subject.length!==2)return fail('PROVENANCE_TYPE','Provenance must identify exactly the OCI manifest and SBOM subjects');
  if(statement.subject.some(subject=>!subject||typeof subject!=='object'||Array.isArray(subject)||typeof subject.name!=='string'||!subject.digest||typeof subject.digest!=='object'))return fail('PROVENANCE_SUBJECT','Provenance subjects must be named digest descriptors');
  const artifactSubject=statement.subject.find(subject=>subject.name==='oci-image-manifest');
  const sbomSubject=statement.subject.find(subject=>subject.name==='sbom');
  if(artifactSubject?.digest?.sha256!==artifactDigest.slice(7))return fail('PROVENANCE_SUBJECT','Provenance subject does not identify the verified OCI manifest');
  if(sbomSubject?.digest?.sha256!==sbomDigest.slice(7))return fail('PROVENANCE_SBOM','Provenance does not bind the exact SBOM bytes');
  const source=statement.predicate?.buildDefinition?.externalParameters?.source;
  if(!source||source.repository_id!==expected.source_repository_id||source.commit_sha!==expected.source_commit_sha||source.manifest_digest!==expected.manifest_digest||source.build_profile!==expected.build_profile||source.source_policy_id!==expected.source_policy_id||source.source_policy_digest!==expected.source_policy_digest)return fail('PROVENANCE_SOURCE','Provenance source binding does not match the authorized build request');
  const builder=statement.predicate?.runDetails?.builder?.id;
  if(typeof builder!=='string'||!builder.length||builder.length>256)return fail('PROVENANCE_BUILDER','Provenance builder identity is missing or invalid');
  return {ok:true,artifact_digest:artifactDigest,sbom_format:sbomParsed.value.spdxVersion?'SPDX':'CycloneDX',provenance_signer_key_id:envelope.signer_key_id,builder};
}
