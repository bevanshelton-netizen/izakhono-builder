import crypto from 'node:crypto';
import { authorizeRequest } from './fortress.mjs';

const ALLOWED = new Set(['node.inspect','workspace.create']);
const clean = (value, max = 160) => String(value ?? '').trim().slice(0,max);
const now = () => new Date().toISOString();

function bearer(headers = {}) {
  const raw = headers.authorization || headers.Authorization || '';
  const match = String(raw).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}
function sameSecret(a,b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x,y);
}

export function createPersistentNodeJobs({ store, controlToken = process.env.IZAKHONO_CONTROL_TOKEN, nodeTokens = process.env.IZAKHONO_NODE_TOKENS_JSON } = {}) {
  const configuredControl = String(controlToken || '').trim();
  let tokenMap = {};
  try { const parsed=JSON.parse(nodeTokens || '{}'); if(parsed && typeof parsed==='object' && !Array.isArray(parsed)) tokenMap=parsed; } catch {}
  const controlAuth = headers => sameSecret(bearer(headers), configuredControl);
  const nodeAuth = async (headers,id) => {
    const supplied=bearer(headers);
    if(typeof store.verifyAgentCredential==='function'){
      const verified=await store.verifyAgentCredential(id,supplied);
      return verified.ok&&verified.valid;
    }
    return sameSecret(supplied,tokenMap[id]);
  }

  async function submit(headers, input = {}) {
    if (!controlAuth(headers)) return { ok:false,status:401,reason:'control_authentication_required' };
    const nodeId=clean(input.node_id,120), task=clean(input.task,60);
    if (!nodeId || !ALLOWED.has(task)) return { ok:false,status:400,reason:'invalid_node_or_task' };
    const nodeResult=await store.read(nodeId);
    if (!nodeResult.ok) return { ok:false,status:503,reason:nodeResult.reason };
    const node=nodeResult.node;
    if (!node || node.state!=='ready' || node.health!=='healthy' || node.security_posture!=='ready') return { ok:false,status:409,reason:'node_not_ready' };
    const heartbeatTtl=Math.max(30_000,Number(process.env.NODE01_HEARTBEAT_TTL_MS||90_000));
    if(!node.last_seen_at || Date.now()-Date.parse(node.last_seen_at)>heartbeatTtl) return {ok:false,status:409,reason:'node_heartbeat_expired'};
    const gate=authorizeRequest({principal:{id:'izakhono-control',role:'owner',type:'control-plane',authenticated:true,verified:true},action:'execute',resource:`service:node-jobs:${nodeId}`,sensitive:true});
    if (gate.decision!=='allow') return {ok:false,status:gate.decision==='review'?202:403,reason:`fortress_${gate.decision}`,gate};
    const raw=input.input && typeof input.input==='object' && !Array.isArray(input.input) ? input.input : {};
    let taskInput={};
    if(task==='workspace.create') {
      const name=clean(raw.name,60);
      if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}$/.test(name)) return {ok:false,status:400,reason:'invalid_workspace_name'};
      taskInput={name};
    }
    const approvalRequired=task==='workspace.create';
    const job=await store.createJob({
      node_id:nodeId,task,input:taskInput,
      status:'submitted',
      approval_required:approvalRequired,
      idempotency_key:clean(input.idempotency_key,120)||null,
      correlation_id:clean(input.correlation_id,120)||null,
      max_attempts:3
    });
    if(!job.ok) return {ok:false,status:job.status||503,reason:job.reason};
    if(!job.duplicate || job.job.status==='submitted') {
      const audit=await store.appendJobEvent({job_id:job.job.id,node_id:nodeId,event_type:'job.submitted',correlation_id:job.job.correlation_id,payload:{task,approval_required:approvalRequired}});
      if(!audit?.ok) return {ok:false,status:503,reason:'job_audit_persistence_failed',job_id:job.job.id};
      if(job.job.status==='submitted') {
        const activated=await store.activateJob(job.job.id,approvalRequired?'awaiting_approval':'queued');
        if(!activated.ok) return {ok:false,status:503,reason:activated.reason,job_id:job.job.id};
        if(activated.job) job.job=activated.job;
        else {const current=await store.getJob(job.job.id);if(!current.ok||!current.job)return {ok:false,status:503,reason:'job_activation_state_unknown'};job.job=current.job;}
      }
    }
    return {ok:true,job:job.job,duplicate:Boolean(job.duplicate),gate};
  }

  async function approve(headers,input={}) {
    if(!controlAuth(headers)) return {ok:false,status:401,reason:'control_authentication_required'};
    const jobId=clean(input.job_id,64);
    if(!jobId) return {ok:false,status:400,reason:'job_id_required'};
    const gate=authorizeRequest({principal:{id:'izakhono-control',role:'owner',type:'control-plane',authenticated:true,verified:true},action:'approve',resource:`service:node-jobs:${jobId}`,sensitive:true});
    if(gate.decision!=='allow') return {ok:false,status:gate.decision==='review'?202:403,reason:`fortress_${gate.decision}`,gate};
    const current=await store.getJob(jobId);
    if(!current.ok) return {ok:false,status:503,reason:current.reason};
    if(!current.job || current.job.status!=='awaiting_approval') return {ok:false,status:409,reason:'job_not_awaiting_approval'};
    const audit=await store.appendJobEvent({job_id:jobId,node_id:current.job.node_id,event_type:'job.approval_authorized',correlation_id:current.job.correlation_id,payload:{approved_by:'izakhono-owner'}});
    if(!audit?.ok) return {ok:false,status:503,reason:'job_audit_persistence_failed'};
    const result=await store.approveJob(jobId,'izakhono-owner');
    if(!result.ok) return {ok:false,status:503,reason:result.reason};
    if(!result.job) return {ok:false,status:409,reason:'job_not_awaiting_approval'};
    return {ok:true,job:result.job,gate};
  }

  async function cancel(headers,input={}) {
    if(!controlAuth(headers)) return {ok:false,status:401,reason:'control_authentication_required'};
    const jobId=clean(input.job_id,64);
    if(!jobId) return {ok:false,status:400,reason:'job_id_required'};
    const current=await store.getJob(jobId);
    if(!current.ok) return {ok:false,status:503,reason:current.reason};
    if(!current.job || !['submitted','awaiting_approval','queued'].includes(current.job.status)) return {ok:false,status:409,reason:'job_not_cancellable'};
    const audit=await store.appendJobEvent({job_id:jobId,node_id:current.job.node_id,event_type:'job.cancel_requested',correlation_id:current.job.correlation_id,payload:{}});
    if(!audit?.ok) return {ok:false,status:503,reason:'job_audit_persistence_failed'};
    const result=await store.cancelJob(jobId);
    if(!result.ok) return {ok:false,status:503,reason:result.reason};
    if(!result.job) return {ok:false,status:409,reason:'job_not_cancellable'};
    return {ok:true,job:result.job};
  }

  async function claim(headers,input={}) {
    const nodeId=clean(input.node_id,120);
    if(!nodeId || !(await nodeAuth(headers,nodeId))) return {ok:false,status:401,reason:'node_authentication_required'};
    const nodeResult=await store.read(nodeId);
    if(!nodeResult.ok) return {ok:false,status:503,reason:nodeResult.reason};
    const node=nodeResult.node;
    if(!node || node.state!=='ready' || node.health!=='healthy' || node.security_posture!=='ready') return {ok:false,status:409,reason:'node_not_ready'};
    const heartbeatTtl=Math.max(30_000,Number(process.env.NODE01_HEARTBEAT_TTL_MS||90_000));
    if(!node.last_seen_at || Date.now()-Date.parse(node.last_seen_at)>heartbeatTtl) return {ok:false,status:409,reason:'node_heartbeat_expired'};
    const leaseOwner=clean(input.agent_instance,120)||nodeId;
    const result=await store.claimJob(nodeId,leaseOwner,60);
    if(!result.ok) return {ok:false,status:503,reason:result.reason};
    return {ok:true,job:result.job||null};
  }

  async function complete(headers,input={}) {
    const nodeId=clean(input.node_id,120),jobId=clean(input.job_id,64),leaseOwner=clean(input.agent_instance,120);
    if(!nodeId || !jobId || !leaseOwner || !(await nodeAuth(headers,nodeId))) return {ok:false,status:401,reason:'node_authentication_required'};
    const outcome=input.status==='succeeded'?'succeeded':input.status==='failed'?'failed':'';
    if(!outcome) return {ok:false,status:400,reason:'invalid_job_outcome'};
    const resultValue=input.result && typeof input.result==='object' && !Array.isArray(input.result)?input.result:null;
    if(resultValue && Buffer.byteLength(JSON.stringify(resultValue),'utf8')>16_384) return {ok:false,status:413,reason:'job_result_too_large'};
    const result=await store.finishJob(jobId,nodeId,leaseOwner,{status:outcome,result:resultValue,error_code:clean(input.error_code,80)||null});
    if(!result.ok) return {ok:false,status:503,reason:result.reason};
    if(!result.job) return {ok:false,status:409,reason:'job_lease_not_owned_or_not_running'};
    return {ok:true,job:result.job};
  }

  async function list(headers,input={}) {
    if(!controlAuth(headers)) return {ok:false,status:401,reason:'control_authentication_required'};
    const result=await store.listJobs({nodeId:clean(input.node_id,120)||null,limit:input.limit});
    return result.ok?{ok:true,jobs:result.jobs}:{ok:false,status:503,reason:result.reason};
  }

  async function get(headers,input={}) {
    if(!controlAuth(headers)) return {ok:false,status:401,reason:'control_authentication_required'};
    const id=clean(input.job_id,64);
    if(!id) return {ok:false,status:400,reason:'job_id_required'};
    const result=await store.getJob(id);
    return !result.ok?{ok:false,status:503,reason:result.reason}:result.job?{ok:true,job:result.job}:{ok:false,status:404,reason:'job_not_found'};
  }

  return {submit,approve,cancel,claim,complete,list,get,contract:{persistence:store?.contract?.persistence||'unknown',allowlistedTasks:[...ALLOWED]}};
}
