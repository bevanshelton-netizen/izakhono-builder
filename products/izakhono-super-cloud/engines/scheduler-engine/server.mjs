import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createNodeAgentDispatcher } from './node-agent-dispatch.mjs';

const PORT = Number(process.env.PORT || 8192);
const ADMIN_TOKEN = process.env.SUPER_CLOUD_ADMIN_TOKEN || '';
const NODE_REGION = process.env.NODE_REGION || 'za-jhb-01';
const DATA_DIR = process.env.DATA_DIR || '/var/lib/scheduler-engine';
const dispatcher = createNodeAgentDispatcher({
  baseUrl: process.env.NODE_AGENT_URL || 'http://node-agent:8193',
  token: process.env.NODE_AGENT_TOKEN || ADMIN_TOKEN
});
const regions = new Map([
  ['za-jhb-01',{region:'za-jhb-01',class:'owned'}],
  ['za-cpt-01',{region:'za-cpt-01',class:'owned'}],
  ['eu-fra-01',{region:'eu-fra-01',class:'external-fallback'}],
  ['us-east-01',{region:'us-east-01',class:'external-fallback'}]
]);

function json(res,status,payload) {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(JSON.stringify(payload));
}
function auth(req, token = ADMIN_TOKEN) {
  if (!token || typeof req.headers.authorization !== 'string') return false;
  const actual = Buffer.from(req.headers.authorization);
  const expected = Buffer.from(`Bearer ${token}`);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
async function body(req) {
  const chunks=[]; let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>64*1024) throw Object.assign(new Error('request_too_large'),{statusCode:413});
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('invalid_json'),{statusCode:400}); }
}

export function createSchedulerServer({
  dispatch = dispatcher.dispatch,
  heartbeat = dispatcher.heartbeat,
  adminToken = ADMIN_TOKEN,
  nodeRegion = NODE_REGION,
  dataDir = DATA_DIR,
  now = () => Date.now()
} = {}) {
  const plans = new Map();
  let stateLoaded=false;
  let writeQueue=Promise.resolve();

  async function loadState() {
    if(stateLoaded) return;
    await fs.mkdir(dataDir,{recursive:true});
    try {
      const stored=JSON.parse(await fs.readFile(path.join(dataDir,'plans.json'),'utf8'));
      if(Array.isArray(stored)) {
        for(const plan of stored) {
          if(plan && typeof plan.id==='string' && typeof plan.state==='string') plans.set(plan.id,plan);
        }
      }
    } catch(error) {
      if(error.code!=='ENOENT') throw Object.assign(new Error('scheduler_state_unavailable'),{statusCode:503});
    }
    let recovered=false;
    for(const plan of plans.values()) {
      if(plan.state==='dispatching') {
        plan.state='dispatch-outcome-unknown';
        plan.recoveredAt=new Date(now()).toISOString();
        plan.recoveryNote='Scheduler restarted during dispatch; outcome requires reconciliation before retry.';
        recovered=true;
      }
    }
    if(recovered) await persistPlans();
    stateLoaded=true;
  }

  function persistPlans() {
    const snapshot=JSON.stringify([...plans.values()]);
    writeQueue=writeQueue.then(async()=>{
      const target=path.join(dataDir,'plans.json');
      const temporary=path.join(dataDir,`.plans.${process.pid}.tmp`);
      await fs.writeFile(temporary,snapshot,{mode:0o600});
      await fs.rename(temporary,target);
    });
    return writeQueue;
  }

  async function liveNode() {
    let lease;
    try { lease=await heartbeat(); }
    catch { return null; }
    const heartbeatAt=Date.parse(lease?.heartbeatAt);
    const expires=Date.parse(lease?.leaseExpiresAt);
    const leaseSeconds=lease?.leaseSeconds;
    const age=now()-heartbeatAt;
    const capacity=lease?.capacity;
    const sampledAt=Date.parse(capacity?.sampledAt);
    const sampleAge=now()-sampledAt;
    const validCapacity=capacity?.scope==='agent-visible-os' &&
      Number.isInteger(capacity.cpuCount) && capacity.cpuCount>=1 && capacity.cpuCount<=1024 &&
      Number.isFinite(capacity.effectiveCpuCores) && capacity.effectiveCpuCores>0 && capacity.effectiveCpuCores<=capacity.cpuCount &&
      capacity.loadScope==='host-load-average' &&
      Number.isFinite(capacity.load1) && capacity.load1>=0 &&
      Number.isFinite(capacity.loadPerCpu) && capacity.loadPerCpu>=0 &&
      Math.abs(capacity.loadPerCpu-(capacity.load1/capacity.effectiveCpuCores))<0.05 &&
      Number.isFinite(capacity.totalMemoryBytes) && capacity.totalMemoryBytes>0 &&
      Number.isFinite(capacity.freeMemoryBytes) && capacity.freeMemoryBytes>=0 &&
      capacity.freeMemoryBytes<=capacity.totalMemoryBytes &&
      Number.isFinite(capacity.memoryAvailablePercent) && capacity.memoryAvailablePercent>=0 &&
      capacity.memoryAvailablePercent<=100 &&
      Math.abs(capacity.memoryAvailablePercent-(capacity.freeMemoryBytes/capacity.totalMemoryBytes*100))<1 &&
      Number.isFinite(capacity.diskTotalBytes) && capacity.diskTotalBytes>0 &&
      Number.isFinite(capacity.diskAvailableBytes) && capacity.diskAvailableBytes>=0 &&
      capacity.diskAvailableBytes<=capacity.diskTotalBytes &&
      Number.isFinite(capacity.diskAvailablePercent) && capacity.diskAvailablePercent>=0 &&
      capacity.diskAvailablePercent<=100 &&
      Math.abs(capacity.diskAvailablePercent-(capacity.diskAvailableBytes/capacity.diskTotalBytes*100))<1 &&
      capacity.diskAvailablePercent>=10 &&
      Number.isFinite(sampledAt) && sampleAge>=-5_000 && sampleAge<=30_000 &&
      capacity.loadPerCpu<=1.5 && capacity.memoryAvailablePercent>=20 &&
      (() => {
        const interval = capacity.containerCpuInterval;
        if (interval == null) return true;
        return interval.scope === 'cgroup-v2-interval' &&
          Number.isFinite(interval.intervalMs) && interval.intervalMs >= 250 && interval.intervalMs <= 120_000 &&
          Number.isFinite(interval.cpuCoresUsed) && interval.cpuCoresUsed >= 0 &&
          Number.isFinite(interval.throttledPeriodPercent) && interval.throttledPeriodPercent >= 0 &&
          interval.throttledPeriodPercent <= 100 &&
          interval.cpuCoresUsed <= capacity.effectiveCpuCores * 0.9 &&
          interval.throttledPeriodPercent <= 20;
      })();
    if(lease?.nodeId!=='NODE01' || lease?.region!==nodeRegion ||
       lease?.capacityClass!=='owned' || lease?.status!=='agent-responsive' ||
       !Number.isInteger(leaseSeconds) || leaseSeconds<1 || leaseSeconds>60 ||
       !Number.isFinite(heartbeatAt) || age < -5_000 || age > leaseSeconds*1000 ||
       !Number.isFinite(expires) || expires<=now() ||
       expires>heartbeatAt+leaseSeconds*1000+1_000 || !validCapacity) return null;
    return lease;
  }

  function choose(input) {
    const requested=input.region;
    if(requested && requested!==nodeRegion) return regions.get(requested) || null;
    return regions.get(nodeRegion) || null;
  }

  return http.createServer(async(req,res)=>{
    const url=new URL(req.url || '/', 'http://127.0.0.1');
    if(url.pathname==='/health'&&req.method==='GET') return json(res,200,{ok:true,engine:'scheduler-engine'});
    if(!auth(req,adminToken)) return json(res,401,{error:'unauthorized'});
    try {
      await loadState();
      if(url.pathname==='/v1/status'&&req.method==='GET') return json(res,200,{engine:'scheduler-engine',plans:plans.size});
      if(url.pathname==='/v1/schedule'&&req.method==='POST') {
        const input=await body(req), target=choose(input);
        if(!target || target.class!=='owned' || target.region!==nodeRegion) return json(res,409,{error:'target_node_not_connected',targetRegion:target?.region||null});
        const lease=await liveNode();
        if(!lease) return json(res,503,{error:'node_capacity_unavailable'});
        const plan={id:crypto.randomUUID(),workloadId:input.workloadId||null,targetRegion:target.region,capacityClass:target.class,nodeId:lease.nodeId,heartbeatAt:lease.heartbeatAt,leaseExpiresAt:lease.leaseExpiresAt,capacity:lease.capacity,state:'planned',createdAt:new Date(now()).toISOString()};
        plans.set(plan.id,plan);
        await persistPlans();
        return json(res,202,plan);
      }
      if(url.pathname==='/v1/dispatch'&&req.method==='POST') {
        const input=await body(req), target=choose(input);
        if(!target || target.class!=='owned' || target.region!==nodeRegion) return json(res,409,{error:'target_node_not_connected',targetRegion:target?.region||null,capacityClass:target?.class||null});
        const lease=await liveNode();
        if(!lease) return json(res,503,{error:'node_capacity_unavailable'});
        const plan={id:crypto.randomUUID(),workloadId:input.workloadId,targetRegion:target.region,capacityClass:target.class,nodeId:lease.nodeId,heartbeatAt:lease.heartbeatAt,leaseExpiresAt:lease.leaseExpiresAt,capacity:lease.capacity,state:'dispatching',createdAt:new Date(now()).toISOString()};
        plans.set(plan.id,plan);
        await persistPlans();
        try {
          const result=await dispatch({workloadId:input.workloadId,image:input.image});
          plan.state=result?.workload?.status || 'accepted-by-node-agent';
          plan.executionMode=result?.workload?.executionMode || 'registry-only';
          plan.agentResponse=result;
          plan.dispatchedAt=new Date(now()).toISOString();
          await persistPlans();
          return json(res,202,{ok:true,plan});
        } catch(error) {
          plan.state='dispatch-failed';
          plan.error=error.publicCode || error.code || 'node_agent_dispatch_failed';
          plan.failedAt=new Date(now()).toISOString();
          await persistPlans();
          return json(res,error.statusCode || (error.code==='INVALID_IMAGE_DIGEST'||error.code==='INVALID_WORKLOAD_ID'?400:502),{ok:false,plan});
        }
      }
      const planId=url.pathname.startsWith('/v1/plans/') ? url.pathname.slice('/v1/plans/'.length) : '';
      if(req.method==='GET'&&/^[a-f0-9-]{36}$/.test(planId)) {
        const plan=plans.get(planId);
        if(!plan) return json(res,404,{error:'plan_not_found'});
        return json(res,200,{ok:true,plan});
      }
      return json(res,404,{error:'not_found'});
    } catch(error) {
      return json(res,error.statusCode||400,{error:error.statusCode===413?'request_too_large':error.statusCode===503?'scheduler_state_unavailable':'bad_request'});
    }
  });
}

if (process.argv[1] && new URL(`file://${process.argv[1]}`).href === import.meta.url) {
  createSchedulerServer().listen(PORT,'0.0.0.0',()=>console.log(`scheduler-engine listening on ${PORT}`));
}
