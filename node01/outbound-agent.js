import os from 'node:os';
import crypto from 'node:crypto';

const TASKS = new Set(['node.inspect','workspace.create']);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function clean(value, max = 200) { return String(value ?? '').trim().slice(0, max); }
async function responseJson(response) {
  try { return await response.json(); } catch { return null; }
}

export function createOutboundHeartbeatAgent({
  baseUrl,
  nodeId,
  token,
  localToken = '',
  localPort = 8940,
  revision = process.env.GIT_COMMIT_SHA || 'unknown',
  intervalMs = 30_000,
  pollIntervalMs = 500,
  executionTimeoutMs = 45_000,
  fetchImpl = globalThis.fetch,
  onState = () => {}
} = {}) {
  const base = clean(baseUrl).replace(/\/+$/, '');
  const id = clean(nodeId, 120);
  const secret = String(token || '');
  const localSecret = String(localToken || '');
  if (!base || !id || !secret || typeof fetchImpl !== 'function') throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID');
  let controlPlane;
  try { controlPlane = new URL(base); } catch { throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID'); }
  if (controlPlane.protocol !== 'https:' || controlPlane.username || controlPlane.password ||
      controlPlane.search || controlPlane.hash || !/^[a-zA-Z0-9._-]{1,120}$/.test(id)) {
    throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID');
  }
  const target = new URL(`/api/nodes/${encodeURIComponent(id)}/heartbeat`, controlPlane);
  const localBase = `http://127.0.0.1:${Math.max(1,Math.min(65535,Number(localPort)||8940))}`;
  let timer = null, stopped = false, running = false, inFlight = false, failures = 0;
  const agentInstance = crypto.randomUUID();

  async function controlRequest(url, body) {
    return fetchImpl(url,{method:'POST',redirect:'error',headers:{authorization:`Bearer ${secret}`,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8_000)});
  }
  async function finishRemote(job,status,result,errorCode) {
    const url=new URL(`/api/nodes/${encodeURIComponent(id)}/jobs/${encodeURIComponent(job.id)}/complete`,controlPlane);
    const response=await controlRequest(url,{node_id:id,agent_instance:agentInstance,status,result:result||null,error_code:errorCode||null});
    return {ok:response.ok,status:response.status};
  }

  async function executeOneJob() {
    if (!localSecret) return {ok:true,skipped:'local_runtime_token_not_configured'};
    const claimUrl=new URL(`/api/nodes/${encodeURIComponent(id)}/jobs/claim`,controlPlane);
    const claimResponse=await controlRequest(claimUrl,{node_id:id,agent_instance:agentInstance});
    if(!claimResponse.ok) return {ok:false,stage:'claim',status:claimResponse.status};
    const claim=await responseJson(claimResponse);
    const job=claim?.job;
    if(!job) return {ok:true,job:null};
    if(!TASKS.has(job.task)) {
      const completed=await finishRemote(job,'failed',null,'task_not_allowlisted');
      return {ok:false,stage:'validation',completion:completed};
    }

    const localCreate=await fetchImpl(new URL('/api/v1/jobs',localBase),{
      method:'POST',redirect:'error',
      headers:{authorization:`Bearer ${localSecret}`,'content-type':'application/json','idempotency-key':job.id},
      body:JSON.stringify({task:job.task,input:job.input||{},idempotency_key:job.id}),
      signal:AbortSignal.timeout(8_000)
    });
    const localAccepted=await responseJson(localCreate);
    if(!localCreate.ok || !localAccepted?.job?.id) {
      const completed=await finishRemote(job,'failed',null,'local_task_rejected');
      return {ok:false,stage:'local_submit',status:localCreate.status,completion:completed};
    }

    const localJobId=localAccepted.job.id;
    const deadline=Date.now()+Math.max(1_000,Math.min(45_000,Number(executionTimeoutMs)||45_000));
    let terminal=null;
    while(Date.now()<deadline && !stopped) {
      const statusResponse=await fetchImpl(new URL(`/api/v1/jobs/${encodeURIComponent(localJobId)}`,localBase),{
        method:'GET',redirect:'error',headers:{authorization:`Bearer ${localSecret}`},signal:AbortSignal.timeout(8_000)
      });
      if(!statusResponse.ok) break;
      const current=await responseJson(statusResponse);
      if(current && ['succeeded','failed','cancelled'].includes(current.status)) { terminal=current; break; }
      await sleep(Math.max(0,Math.min(2_000,Number(pollIntervalMs)||0)));
    }
    if(!terminal) return {ok:false,stage:'local_wait',reason:'execution_pending_lease_will_expire'};
    const success=terminal.status==='succeeded';
    const completed=await finishRemote(job,success?'succeeded':'failed',success?terminal.result:null,success?null:clean(terminal.error||terminal.status,80));
    return {ok:completed.ok,job_id:job.id,status:terminal.status,completion:completed};
  }

  async function heartbeat() {
    if (stopped || inFlight) return {ok:false,skipped:true};
    inFlight=true;
    try {
      const response=await fetchImpl(target,{
        method:'POST',redirect:'error',
        headers:{authorization:`Bearer ${secret}`,'content-type':'application/json','x-node-agent-instance':agentInstance},
        body:JSON.stringify({
          node_id:id,health:'healthy',revision:clean(revision,120),runtime:'NODE01-SW',runtime_version:'0.2.0',
          platform:os.platform(),arch:os.arch(),capabilities:['node.inspect','workspace.create','jobs.durable']
        }),
        signal:AbortSignal.timeout(8_000)
      });
      if(!response.ok) {
        failures++;
        const result={ok:false,status:response.status,failures};
        onState(result); return result;
      }
      failures=0;
      let job=null;
      if(localSecret) {
        try { job=await executeOneJob(); }
        catch { job={ok:false,stage:'agent_execution',reason:'job_transport_error'}; }
      }
      const result={ok:true,status:response.status,failures:0,job};
      onState({ok:true,failures:0,job_status:job?.status||null});
      return result;
    } catch {
      failures++;
      const result={ok:false,reason:'control_plane_unreachable',failures};
      onState(result); return result;
    } finally { inFlight=false; }
  }

  return {
    async start() {
      if(running) return;
      stopped=false; running=true;
      await heartbeat();
      timer=setInterval(()=>{heartbeat().catch(()=>{});},Math.max(10_000,intervalMs));
      timer.unref?.();
    },
    async stop() {
      stopped=true; running=false;
      if(timer) clearInterval(timer);
      timer=null;
      while(inFlight) await sleep(5);
    },
    heartbeat,
    getState(){return {running,failures,in_flight:inFlight,job_polling_enabled:Boolean(localSecret)}}
  };
}

export function startOutboundAgentFromEnv(env=process.env) {
  const baseUrl=env.IZAKHONO_CONTROL_PLANE_URL, nodeId=env.NODE01_NODE_ID, token=env.NODE01_AGENT_TOKEN;
  if(!baseUrl&&!nodeId&&!token) return null;
  const agent=createOutboundHeartbeatAgent({
    baseUrl,nodeId,token,localToken:env.NODE01_CONTROL_TOKEN,
    localPort:Number(env.NODE01_PORT||8940),
    revision:env.GIT_COMMIT_SHA||'unknown',
    intervalMs:Number(env.NODE01_HEARTBEAT_INTERVAL_MS||30_000),
    onState:state=>console.log(`NODE01_HEARTBEAT=${state.ok?'ACKNOWLEDGED':'RETRY'}`)
  });
  agent.start().catch(()=>console.log('NODE01_HEARTBEAT=START_FAILED'));
  return agent;
}
