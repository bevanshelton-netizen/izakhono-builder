import crypto from 'node:crypto';

const MAX_POLICY_BYTES=1024*1024;
const POLICY_ID=/^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/;
const SHA=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const DIGEST=/^sha256:[a-f0-9]{64}$/;
const HOST=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const fail=(code,message)=>({ok:false,code,message});
const only=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
const digest=bytes=>'sha256:'+crypto.createHash('sha256').update(bytes).digest('hex');

function secureHttpsUrl(value) {
  try {
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password&&!url.hash&&!url.search&&(!url.port||url.port==='443')&&HOST.test(url.hostname);
  } catch { return false; }
}

export function verifySourcePolicyManifest(raw,expected) {
  const bytes=Buffer.isBuffer(raw)?raw:Buffer.from(raw??'');
  if(!bytes.length||bytes.length>MAX_POLICY_BYTES)return fail('SOURCE_POLICY_SIZE','Source policy manifest is empty or exceeds 1 MiB');
  const actualDigest=digest(bytes);
  if(actualDigest!==expected?.source_policy_digest)return fail('SOURCE_POLICY_DIGEST_MISMATCH','Source policy bytes do not match the authorized SHA-256 digest');
  let policy;
  try { policy=JSON.parse(bytes.toString('utf8')); } catch { return fail('SOURCE_POLICY_JSON','Source policy manifest is not valid JSON'); }
  const keys=['schema_version','policy_id','source_repository_id','build_profile','egress_hosts','images','http_sources','git_sources'];
  if(!only(policy,keys)||keys.some(key=>!(key in policy)))return fail('SOURCE_POLICY_SHAPE','Source policy manifest has missing or undeclared properties');
  if(policy.schema_version!=='izakhono.host.source-policy.v1'||!POLICY_ID.test(String(policy.policy_id)))return fail('SOURCE_POLICY_VERSION','Unsupported source policy version or identifier');
  if(policy.policy_id!==expected.source_policy_id||policy.source_repository_id!==expected.source_repository_id||policy.build_profile!==expected.build_profile)return fail('SOURCE_POLICY_BINDING','Source policy is not bound to the authorized ID, repository and build profile');
  if(!Array.isArray(policy.egress_hosts)||!Array.isArray(policy.images)||!Array.isArray(policy.http_sources)||!Array.isArray(policy.git_sources))return fail('SOURCE_POLICY_LISTS','Source policy source lists must be arrays');
  if(policy.egress_hosts.some(host=>typeof host!=='string'||host!==host.toLowerCase()||!HOST.test(host))||new Set(policy.egress_hosts).size!==policy.egress_hosts.length)return fail('SOURCE_POLICY_HOSTS','Egress hosts must be unique exact DNS names without wildcards');
  const egress=new Set(policy.egress_hosts);
  const imageRefs=new Set();
  for(const image of policy.images) {
    if(!only(image,['reference','digest'])||typeof image.reference!=='string'||!/^docker-image:\/\/[^\s@]+$/.test(image.reference)||!DIGEST.test(String(image.digest)))return fail('SOURCE_POLICY_IMAGE','Every image source must have a mutable reference paired with an immutable SHA-256 digest');
    if(imageRefs.has(image.reference))return fail('SOURCE_POLICY_DUPLICATE','Duplicate image source reference');
    imageRefs.add(image.reference);
    let url;try{url=new URL(image.reference)}catch{return fail('SOURCE_POLICY_IMAGE','Invalid image source reference')};
    const separator=url.pathname.lastIndexOf(':');
    const imageName=url.pathname.slice(1,separator);
    const imageTag=url.pathname.slice(separator+1);
    const validName=/^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/.test(imageName);
    const validTag=/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(imageTag);
    if(!HOST.test(url.hostname)||url.username||url.password||url.port||url.search||url.hash||!validName||!validTag||!egress.has(url.hostname))return fail('SOURCE_POLICY_EGRESS','Image registry host and immutable image tag must match the exact source allowlist');
  }
  const httpUrls=new Set();
  for(const source of policy.http_sources) {
    if(!only(source,['url','checksum'])||typeof source.url!=='string'||!secureHttpsUrl(source.url)||!DIGEST.test(String(source.checksum)))return fail('SOURCE_POLICY_HTTP','HTTP source must be HTTPS and carry a SHA-256 checksum');
    const url=new URL(source.url);
    if(!egress.has(url.hostname))return fail('SOURCE_POLICY_EGRESS','HTTP source host is not in the exact egress allowlist');
    if(httpUrls.has(source.url))return fail('SOURCE_POLICY_DUPLICATE','Duplicate HTTP source URL');
    httpUrls.add(source.url);
  }
  const gitUrls=new Set();
  for(const source of policy.git_sources) {
    if(!only(source,['repository_url','commit_sha'])||typeof source.repository_url!=='string'||!secureHttpsUrl(source.repository_url)||!SHA.test(String(source.commit_sha)))return fail('SOURCE_POLICY_GIT','Git source must use HTTPS and a full immutable commit SHA');
    const url=new URL(source.repository_url);
    if(url.search||!egress.has(url.hostname))return fail('SOURCE_POLICY_EGRESS','Git source host is not in the exact egress allowlist');
    if(gitUrls.has(source.repository_url))return fail('SOURCE_POLICY_DUPLICATE','Duplicate Git source URL');
    gitUrls.add(source.repository_url);
  }
  return {ok:true,policy_id:policy.policy_id,source_policy_digest:actualDigest,source_repository_id:policy.source_repository_id,build_profile:policy.build_profile,egress_hosts:[...policy.egress_hosts],counts:{images:policy.images.length,http_sources:policy.http_sources.length,git_sources:policy.git_sources.length}};
}
