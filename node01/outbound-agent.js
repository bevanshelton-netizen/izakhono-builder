import os from 'node:os';
import crypto from 'node:crypto';
function clean(value,max=200){return String(value??'').trim().slice(0,max);}
export function createOutboundHeartbeatAgent({baseUrl,nodeId,token,revision=process.env.GIT_COMMIT_SHA||'unknown',intervalMs=30_000,pollIntervalMs=5_000,fetchImpl=globalThis.fetch,executeTask=async()=>{throw new Error('remote_task_executor_unavailable');},onState=()=>{}}={}){
 const base=clean(baseUrl).replace(/\/+$/,''); const id=clean(nodeId,120); const secret=String(token||'');
 if(!base||!id||secret.length<32||typeof fetchImpl!=='function'||typeof executeTask!=='function')throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID');
 let controlPlane;try{controlPlane=new URL(base);}catch{throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID');}
 if(controlPlane.protocol!=='https:'||controlPlane.username||controlPlane.password||controlPlane.search||controlPlane.hash||!controlPlane.pathname.endsWith('/functions/v1/izakhono-one-api')||!/^[a-zA-Z0-9._-]{1,120}$/.test(id))throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID');
 const heartbeatPath=`/api/nodes/${encodeURIComponent(id)}/heartbeat`;
 const claimPath=`/api/nodes/${encodeURIComponent(id)}/jobs/claim`;
 let timer=null,pollTimer=null,stopped=false,running=false,heartbeatInFlight=false,pollInFlight=false,failures=0,heartbeatFresh=false;
 const agentInstance=crypto.randomUUID();
 const headers={authorization:`Bearer ${secret}`,'content-type':'application/json','x-node-agent-instance':agentInstance};
 async function post(path,body,timeoutMs=8_000){return fetchImpl(controlPlane.toString(),{method:'POST',redirect:'error',headers,body:JSON.stringify({action:'node_control',path,method:'POST',payload:body}),signal:AbortSignal.timeout(timeoutMs)});}
 async function responseJson(response){try{return await response.json();}catch{return null;}}
 async function heartbeat(){
  if(stopped||heartbeatInFlight)return {ok:false,skipped:true};heartbeatInFlight=true;
  try{const response=await post(heartbeatPath,{node_id:id,health:'healthy',revision:clean(revision,120),runtime:'NODE01-SW',runtime_version:'0.2.0',platform:os.platform(),arch:os.arch(),capabilities:['node.inspect','workspace.create','jobs.durable','jobs.remote']});
   const body=await responseJson(response);
   if(!response.ok||body?.ok!==true||body?.node?.node_id!==id){heartbeatFresh=false;failures++;const result={ok:false,status:response.status,reason:'heartbeat_not_acknowledged',failures};onState({type:'heartbeat',...result});return result;}
   heartbeatFresh=true;failures=0;const result={ok:true,status:response.status,failures:0};onState({type:'heartbeat',...result});return result;
  }catch{heartbeatFresh=false;failures++;const result={ok:false,reason:'control_plane_unreachable',failures};onState({type:'heartbeat',...result});return result;}finally{heartbeatInFlight=false;}
 }
 async function complete(job,status,result,errorCode){
  const path=`/api/nodes/${encodeURIComponent(id)}/jobs/${encodeURIComponent(job.id)}/complete`;
  try{const response=await post(path,{node_id:id,agent_instance:agentInstance,status,result,error_code:errorCode},20_000);const body=await responseJson(response);return {ok:response.ok&&body?.ok===true&&body?.job?.id===job.id,status:response.status,reason:response.ok&&body?.ok===true&&body?.job?.id===job.id?undefined:'completion_not_acknowledged'};}catch{return {ok:false,reason:'completion_unreachable'};}
 }
 async function poll(){
  if(stopped||pollInFlight||!heartbeatFresh)return {ok:false,skipped:true};pollInFlight=true;
  try{const claim=await post(claimPath,{node_id:id,agent_instance:agentInstance});const payload=await responseJson(claim);if(!claim.ok||payload?.ok!==true){if(claim.status===401||claim.status===409)heartbeatFresh=false;const result={ok:false,status:claim.status,reason:'job_claim_rejected'};onState({type:'poll',...result});return result;}
   const job=payload.job;if(!job)return {ok:true,idle:true};
   if(!['node.inspect','workspace.create'].includes(job.task)){await complete(job,'failed',null,'task_not_allowlisted');return {ok:false,reason:'task_not_allowlisted'};}
   try{const result=await executeTask(job.task,job.input||{},{jobId:job.id,correlationId:job.correlation_id});const finished=await complete(job,'succeeded',result,null);if(!finished.ok)return {ok:false,reason:'completion_rejected'};onState({type:'job',ok:true,jobId:job.id,status:'succeeded'});return {ok:true,jobId:job.id,status:'succeeded'};}
   catch(error){const code=clean(error?.code||error?.message||'task_failed',80).replace(/[^a-zA-Z0-9_.-]/g,'_');const finished=await complete(job,'failed',null,code);onState({type:'job',ok:false,jobId:job.id,status:finished.ok?'failed':'completion_rejected'});return {ok:false,jobId:job.id,status:finished.ok?'failed':'completion_rejected'};}
  }catch{const result={ok:false,reason:'control_plane_unreachable'};onState({type:'poll',...result});return result;}finally{pollInFlight=false;}
 }
 return {async start(){if(running)return;stopped=false;running=true;await heartbeat();if(heartbeatFresh)await poll();timer=setInterval(()=>{heartbeat().catch(()=>{});},Math.max(10_000,intervalMs));pollTimer=setInterval(()=>{poll().catch(()=>{});},Math.max(2_000,pollIntervalMs));timer.unref?.();pollTimer.unref?.();},
  async stop(){stopped=true;running=false;if(timer)clearInterval(timer);if(pollTimer)clearInterval(pollTimer);timer=null;pollTimer=null;while(heartbeatInFlight||pollInFlight)await new Promise(resolve=>setTimeout(resolve,5));},
  heartbeat,poll,getState(){return {running,failures,heartbeat_fresh:heartbeatFresh,heartbeat_in_flight:heartbeatInFlight,poll_in_flight:pollInFlight};}};
}
export function startOutboundAgentFromEnv(env=process.env,executeTask){
 const baseUrl=env.IZAKHONO_CONTROL_PLANE_URL,nodeId=env.NODE01_NODE_ID,token=env.NODE01_AGENT_TOKEN;if(!baseUrl&&!nodeId&&!token)return null;
 const agent=createOutboundHeartbeatAgent({baseUrl,nodeId,token,executeTask,revision:env.GIT_COMMIT_SHA||'unknown',intervalMs:Number(env.NODE01_HEARTBEAT_INTERVAL_MS||30_000),pollIntervalMs:Number(env.NODE01_JOB_POLL_INTERVAL_MS||5_000),onState:state=>{if(state.type==='heartbeat')console.log(`NODE01_HEARTBEAT=${state.ok?'ACKNOWLEDGED':'RETRY'}`);if(state.type==='job')console.log(`NODE01_REMOTE_JOB=${state.status||'ERROR'}`);}});
 agent.start().catch(()=>console.log('NODE01_OUTBOUND_AGENT=START_FAILED'));return agent;
}
