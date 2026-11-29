import http from 'node:http';
import crypto from 'node:crypto';
import { createNodeAgentDispatcher } from './node-agent-dispatch.mjs';

const PORT = Number(process.env.PORT || 8192);
const ADMIN_TOKEN = process.env.SUPER_CLOUD_ADMIN_TOKEN || '';
const NODE_REGION = process.env.NODE_REGION || 'za-jhb-01';
const plans = new Map();
const dispatcher = createNodeAgentDispatcher({
  baseUrl: process.env.NODE_AGENT_URL || 'http://node-agent:8193',
  token: process.env.NODE_AGENT_TOKEN || ADMIN_TOKEN
});
const regions = new Map([
  ['za-jhb-01',{region:'za-jhb-01',class:'owned',available:true}],
  ['za-cpt-01',{region:'za-cpt-01',class:'owned',available:true}],
  ['eu-fra-01',{region:'eu-fra-01',class:'external-fallback',available:true}],
  ['us-east-01',{region:'us-east-01',class:'external-fallback',available:true}]
]);

function json(res,status,payload) {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(JSON.stringify(payload));
}
function auth(req) { return Boolean(ADMIN_TOKEN) && req.headers.authorization===`Bearer ${ADMIN_TOKEN}`; }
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
function choose(input) {
  const requested=input.region;
  if (requested && regions.get(requested)?.available) return regions.get(requested);
  return [...regions.values()].find(r=>r.class==='owned'&&r.available) || [...regions.values()].find(r=>r.available);
}

export function createSchedulerServer({ dispatch = dispatcher.dispatch, adminToken = ADMIN_TOKEN, nodeRegion = NODE_REGION } = {}) {
  return http.createServer(async(req,res)=>{
    const url=new URL(req.url || '/', 'http://127.0.0.1');
    if(url.pathname==='/health'&&req.method==='GET') return json(res,200,{ok:true,engine:'scheduler-engine'});
    if(!adminToken || req.headers.authorization!==`Bearer ${adminToken}`) return json(res,401,{error:'unauthorized'});
    try {
      if(url.pathname==='/v1/status'&&req.method==='GET') return json(res,200,{engine:'scheduler-engine',plans:plans.size});
      if(url.pathname==='/v1/schedule'&&req.method==='POST') {
        const input=await body(req), target=choose(input);
        if(!target) return json(res,503,{error:'no_capacity'});
        const plan={id:crypto.randomUUID(),workloadId:input.workloadId||null,targetRegion:target.region,capacityClass:target.class,reason:target.class==='owned'?'owned-first':'owned-capacity-unavailable',state:'planned',createdAt:new Date().toISOString()};
        plans.set(plan.id,plan);
        return json(res,202,plan);
      }
      if(url.pathname==='/v1/dispatch'&&req.method==='POST') {
        const input=await body(req), target=choose(input);
        if(!target) return json(res,503,{error:'no_capacity'});
        if(target.class!=='owned' || target.region!==nodeRegion) {
          return json(res,409,{error:'target_node_not_connected',targetRegion:target.region,capacityClass:target.class});
        }
        const plan={id:crypto.randomUUID(),workloadId:input.workloadId,targetRegion:target.region,capacityClass:target.class,state:'dispatching',createdAt:new Date().toISOString()};
        plans.set(plan.id,plan);
        try {
          const result=await dispatch({workloadId:input.workloadId,image:input.image});
          plan.state=result?.workload?.status || 'accepted-by-node-agent';
          plan.nodeId=result?.workload?.nodeId || 'NODE01';
          plan.executionMode=result?.workload?.executionMode || 'registry-only';
          plan.agentResponse=result;
          plan.dispatchedAt=new Date().toISOString();
          return json(res,202,{ok:true,plan});
        } catch(error) {
          plan.state='dispatch-failed';
          plan.error=error.publicCode || error.code || 'node_agent_dispatch_failed';
          plan.failedAt=new Date().toISOString();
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
      return json(res,error.statusCode||400,{error:error.statusCode===413?'request_too_large':'bad_request'});
    }
  });
}

if (process.argv[1] && new URL(`file://${process.argv[1]}`).href === import.meta.url) {
  createSchedulerServer().listen(PORT,'0.0.0.0',()=>console.log(`scheduler-engine listening on ${PORT}`));
}
