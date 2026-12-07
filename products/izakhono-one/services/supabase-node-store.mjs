function headersFor(schema, key, write = false) {
  const headers = { accept:'application/json', apikey:key, authorization:'Bearer ' + key, 'content-type':'application/json', 'accept-profile':schema };
  if (write) headers['content-profile'] = schema;
  return headers;
}
function parseResponseBody(value) { if (!value) return null; try { return JSON.parse(value); } catch { return null; } }
function trustedSupabaseBase(value) {
  try {
    const raw=String(value||'').trim().replace(/\\/+$/,'');
    const parsed=new URL(raw);
    if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash||(parsed.pathname&&parsed.pathname!=='/'))return null;
    return parsed.origin;
  } catch { return null; }
}
function rowFromNode(node) {
  return { node_id:node.node_id, environment:node.environment, capabilities:node.capabilities||[], runtime_version:node.runtime_version||'unknown', state:node.state||'discovered', health:node.health||'unknown', last_seen_at:node.last_seen_at||null, revision:node.revision||null, security_posture:node.security_posture||'unknown', health_evidence_verified:node.health_evidence_verified===true, security_evidence_verified:node.security_evidence_verified===true, registered_at:node.registered_at||null, desired_workload:node.desired_workload||null, metadata:node.metadata||{} };
}
function rowFromEvent(event={}) {
  return { node_id:String(event.node_id||'').trim(), event_type:String(event.event_type||'node.event').trim(), correlation_id:event.correlation_id||null, payload:event.payload||{} };
}
export function createSupabaseNodeStore({ url=process.env.SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY, schema='one', fetchImpl=globalThis.fetch }={}) {
  const base=String(url||'').trim().replace(/\/+$/,'');
  const secret=String(key||'').trim();
  const available=Boolean(base&&secret&&typeof fetchImpl==='function');
  const nodes=base + '/rest/v1/node_registry';
  const events=base + '/rest/v1/node_events';
  const atomicCommit=base + '/rest/v1/rpc/commit_node_control_state';
  async function request(target,options={}) {
    if(!available)return {ok:false,status:503,reason:'supabase_node_store_not_configured',body:null};
    try {
      const response=await fetchImpl(target,{...options,headers:{...headersFor(schema,secret,Boolean(options.method&&options.method!=='GET')),...(options.headers||{})},signal:options.signal||AbortSignal.timeout(5000)});
      const responseText=await response.text();
      return {ok:response.ok,status:response.status,reason:response.ok?null:'supabase_request_failed',body:parseResponseBody(responseText)};
    } catch(error) { return {ok:false,status:502,reason:'supabase_unreachable',body:null,error:error?.message||String(error)}; }
  }
  return {
    contract:{available,persistence:'supabase',schema,transport:'https-origin-only',sideEffects:'explicit_adapter_only',atomicStateAndEvent:true,secretConfigured:Boolean(secret)},
    async read(nodeId) {
      const id=encodeURIComponent(String(nodeId||'').trim());
      if(!id)return {ok:false,reason:'node_id_required',sideEffects:false};
      const result=await request(nodes + '?select=*&node_id=eq.' + id + '&limit=1');
      if(!result.ok)return {ok:false,reason:result.reason,status:result.status,sideEffects:false};
      return {ok:true,node:result.body?.[0]||null,sideEffects:false};
    },
    async listReady() {
      const result=await request(nodes + '?select=*&state=eq.ready&health=eq.healthy&security_posture=eq.ready&health_evidence_verified=eq.true&security_evidence_verified=eq.true&order=node_id.asc');
      if(!result.ok)return {ok:false,reason:result.reason,status:result.status,sideEffects:false};
      return {ok:true,nodes:Array.isArray(result.body)?result.body:[],sideEffects:false};
    },
    async commitStateAndEvent(node,event={}) {
      const nodeRow=rowFromNode(node);
      const eventRow=rowFromEvent({...event,node_id:nodeRow.node_id});
      if(!nodeRow.node_id||!eventRow.event_type)return {ok:false,reason:'node_and_event_required',sideEffects:false};
      const result=await request(atomicCommit,{method:'POST',body:JSON.stringify({p_node:nodeRow,p_event:eventRow})});
      return result.ok?{ok:result.body?.ok!==false,node:nodeRow,event:eventRow,sideEffects:true}:{ok:false,reason:result.reason,status:result.status,sideEffects:false};
    },
    // Compatibility helpers; production control-plane mutations use the atomic RPC above.
    async upsert(node) {
      const row=rowFromNode(node);
      const result=await request(nodes,{method:'POST',headers:{prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});
      return result.ok?{ok:true,node:row,sideEffects:true}:{ok:false,reason:result.reason,status:result.status,sideEffects:false};
    },
    async appendEvent(event={}) {
      const row=rowFromEvent(event);
      if(!row.node_id)return {ok:false,reason:'node_id_required',sideEffects:false};
      const result=await request(events,{method:'POST',headers:{prefer:'return=minimal'},body:JSON.stringify(row)});
      return result.ok?{ok:true,sideEffects:true}:{ok:false,reason:result.reason,status:result.status,sideEffects:false};
    }
  };
}
