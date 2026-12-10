function headersFor(schema,key) {
  return {accept:'application/json',apikey:key,authorization:'Bearer '+key,'content-type':'application/json','accept-profile':schema,'content-profile':schema};
}
function parse(value) { if(!value)return null; try{return JSON.parse(value);}catch{return null;} }
function trustedSupabaseBase(value) {
  try {
    const parsed=new URL(String(value||'').trim());
    if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash||(parsed.pathname&&parsed.pathname!=='/'))return null;
    return parsed.origin;
  } catch { return null; }
}
export function createSupabaseNodeAttestationStore({
  url=process.env.SUPABASE_URL,
  key=process.env.SUPABASE_SERVICE_ROLE_KEY,
  schema='one',
  fetchImpl=globalThis.fetch
}={}) {
  const base=trustedSupabaseBase(url);
  const secret=String(key||'').trim();
  const available=Boolean(base&&secret&&schema==='one'&&typeof fetchImpl==='function');
  async function rpc(name,args) {
    if(!available)return {ok:false,status:503,reason:'supabase_attestation_store_not_configured'};
    try {
      const response=await fetchImpl(base+'/rest/v1/rpc/'+name,{
        method:'POST',
        redirect:'error',
        headers:headersFor(schema,secret),
        body:JSON.stringify(args),
        signal:AbortSignal.timeout(5000)
      });
      const body=parse(await response.text());
      if(!response.ok)return {ok:false,status:response.status,reason:'supabase_attestation_rpc_failed'};
      return {ok:true,body};
    } catch {
      return {ok:false,status:502,reason:'supabase_attestation_store_unreachable'};
    }
  }
  return {
    contract:{available,persistence:'supabase',schema,transport:'https-origin-only',attestationDurable:true,challengeConsumption:'atomic',secretConfigured:Boolean(secret)},
    async createChallenge(challenge) {
      const result=await rpc('create_node_attestation_challenge',{p_challenge:challenge});
      return result.ok?{ok:true,challenge:result.body}:{ok:false,status:result.status,reason:result.reason};
    },
    async readChallenge(challengeId) {
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(challengeId||''))) {
        return {ok:false,status:400,reason:'valid_challenge_id_required'};
      }
      const result=await rpc('read_node_attestation_challenge',{p_challenge_id:challengeId});
      return result.ok?{ok:true,challenge:result.body||null}:{ok:false,status:result.status,reason:result.reason};
    },
    async getActiveNodeKey(nodeId,keyId) {
      const result=await rpc('get_active_node_attestation_key',{p_node_id:nodeId,p_key_id:keyId});
      if(!result.ok)return {ok:false,status:result.status,reason:result.reason};
      const row=result.body;
      return {ok:true,key:row?{...row,active:row.status==='active'}:null};
    },
    async commitVerifiedAttestation(attestation) {
      const result=await rpc('commit_verified_node_attestation',{p_attestation:attestation});
      return result.ok?{ok:result.body?.ok===true,body:result.body}:{ok:false,status:result.status,reason:result.reason};
    },
    async enrollKey(keyRecord) {
      const result=await rpc('enroll_node_attestation_key',{p_key:keyRecord});
      return result.ok?{ok:result.body?.ok===true,body:result.body}:{ok:false,status:result.status,reason:result.reason};
    },
    async rotateKey(oldKeyId,keyRecord) {
      const result=await rpc('rotate_node_attestation_key',{p_old_key_id:oldKeyId,p_key:keyRecord});
      return result.ok?{ok:result.body?.ok===true,body:result.body}:{ok:false,status:result.status,reason:result.reason};
    },
    async revokeKey(keyId, actorId) {
      const result=await rpc('revoke_node_attestation_key',{p_key_id:keyId,p_actor_id:actorId});
      return result.ok?{ok:result.body?.ok===true,body:result.body}:{ok:false,status:result.status,reason:result.reason};
    }
  };
}
