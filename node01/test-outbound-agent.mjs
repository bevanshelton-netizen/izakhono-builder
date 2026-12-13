import assert from 'node:assert/strict';
import { createOutboundHeartbeatAgent } from './outbound-agent.js';

const calls=[];
const agent=createOutboundHeartbeatAgent({
 baseUrl:'https://control.example.test/functions/v1/izakhono-one-api',nodeId:'node01-sw-prod',token:'node-agent-secret-0123456789abcdef-0123456789abcdef',revision:'abc123',
 fetchImpl:async(url,options)=>{calls.push({url:String(url),options});return {ok:true,status:200,json:async()=>({ok:true,node:{node_id:'node01-sw-prod'}})};}
});
const beat=await agent.heartbeat();
assert.equal(beat.ok,true);
assert.equal(calls[0].url,'https://control.example.test/functions/v1/izakhono-one-api');
assert.equal(calls[0].options.headers.authorization,'Bearer node-agent-secret-0123456789abcdef-0123456789abcdef');
const heartbeatEnvelope=JSON.parse(calls[0].options.body);
assert.equal(heartbeatEnvelope.action,'node_control');
assert.equal(heartbeatEnvelope.path,'/api/nodes/node01-sw-prod/heartbeat');
assert.equal(heartbeatEnvelope.method,'POST');
assert.equal(heartbeatEnvelope.payload.runtime,'NODE01-SW');
assert.equal(heartbeatEnvelope.payload.revision,'abc123');
await agent.stop();
assert.equal(agent.getState().running,false);
assert.throws(()=>createOutboundHeartbeatAgent({}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'https://control.example.test/functions/v1/izakhono-one-api',nodeId:'node01',token:'short-agent-token'}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'http://control.example.test/functions/v1/izakhono-one-api',nodeId:'node01',token:'secret'}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'https://user:password@control.example.test/functions/v1/izakhono-one-api',nodeId:'node01',token:'secret'}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'https://control.example.test/functions/v1/izakhono-one-api',nodeId:'../other-node',token:'secret'}),/CONFIGURATION_INVALID/);

const remoteCalls=[];
let claimed=false,executed=0;
const remoteAgent=createOutboundHeartbeatAgent({
 baseUrl:'https://control.example.test/functions/v1/izakhono-one-api',nodeId:'node01-sw-prod',token:'node-agent-secret-0123456789abcdef-0123456789abcdef',
 fetchImpl:async(url,options)=>{
  const envelope=JSON.parse(options.body),path=envelope.path;remoteCalls.push({path,options,envelope});
  if(path.endsWith('/heartbeat'))return {ok:true,status:200,json:async()=>({ok:true,node:{node_id:'node01-sw-prod'}})};
  if(path.endsWith('/jobs/claim')){
   if(claimed)return {ok:true,status:200,json:async()=>({ok:true,job:null})};
   claimed=true;
   return {ok:true,status:200,json:async()=>({ok:true,job:{id:'remote-job-1',task:'workspace.create',input:{name:'alpha'}}})};
  }
  if(path.endsWith('/remote-job-1/complete'))return {ok:true,status:200,json:async()=>({ok:true,job:{id:'remote-job-1'}})};
  return {ok:false,status:404};
 },
 executeTask:async(task,input,context)=>{executed++;assert.equal(task,'workspace.create');assert.equal(input.name,'alpha');assert.equal(context.jobId,'remote-job-1');return {id:'alpha-123'};}
});
assert.equal((await remoteAgent.heartbeat()).ok,true);
const polled=await remoteAgent.poll();
assert.equal(polled.ok,true);assert.equal(polled.status,'succeeded');assert.equal(executed,1);
assert.ok(remoteCalls.some(c=>c.path.endsWith('/jobs/claim')));
assert.ok(remoteCalls.some(c=>c.path.endsWith('/remote-job-1/complete')));
await remoteAgent.stop();
console.log('NODE01_OUTBOUND_HEARTBEAT_AND_JOB_POLL_TEST=PASS');

let rejectedExecuted=0;
const rejectedAgent=createOutboundHeartbeatAgent({
 baseUrl:'https://control.example.test/functions/v1/izakhono-one-api',nodeId:'node01-sw-prod',token:'node-agent-secret-0123456789abcdef-0123456789abcdef',
 fetchImpl:async(url,options)=>({ok:true,status:200,json:async()=>({ok:false,reason:'audit_persistence_failed'})}),
 executeTask:async()=>{rejectedExecuted++;return {ok:true};}
});
const rejectedBeat=await rejectedAgent.heartbeat();
assert.equal(rejectedBeat.ok,false,'HTTP 200 without an explicit API acknowledgement must not establish heartbeat');
assert.equal(rejectedAgent.getState().heartbeat_fresh,false);
assert.equal((await rejectedAgent.poll()).skipped,true,'unacknowledged heartbeat must prevent job polling');
assert.equal(rejectedExecuted,0);
await rejectedAgent.stop();

let completionRejectedExecuted=0;
const completionRejectedAgent=createOutboundHeartbeatAgent({
 baseUrl:'https://control.example.test/functions/v1/izakhono-one-api',nodeId:'node01-sw-prod',token:'node-agent-secret-0123456789abcdef-0123456789abcdef',
 fetchImpl:async(url,options)=>{
  const path=JSON.parse(options.body).path;
  if(path.endsWith('/heartbeat'))return {ok:true,status:200,json:async()=>({ok:true,node:{node_id:'node01-sw-prod'}})};
  if(path.endsWith('/jobs/claim'))return {ok:true,status:200,json:async()=>({ok:true,job:{id:'remote-job-2',task:'node.inspect',input:{}}})};
  if(path.endsWith('/remote-job-2/complete'))return {ok:true,status:200,json:async()=>({ok:false,reason:'job_lease_invalid_or_expired'})};
  return {ok:false,status:404,json:async()=>({ok:false})};
 },
 executeTask:async()=>{completionRejectedExecuted++;return {status:'healthy'};}
});
await completionRejectedAgent.heartbeat();
const completionRejected=await completionRejectedAgent.poll();
assert.equal(completionRejected.ok,false,'HTTP 200 without matching job completion acknowledgement must not count as success');
assert.equal(completionRejected.reason,'completion_rejected');
assert.equal(completionRejectedExecuted,1);
await completionRejectedAgent.stop();

console.log('NODE01_CONTROL_PLANE_ACKNOWLEDGEMENT_TEST=PASS');
