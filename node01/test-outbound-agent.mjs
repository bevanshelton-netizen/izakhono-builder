import assert from 'node:assert/strict';
import { createOutboundHeartbeatAgent } from './outbound-agent.js';

const calls=[];
const agent=createOutboundHeartbeatAgent({
 baseUrl:'https://control.example.test/',nodeId:'node01-sw-prod',token:'node-agent-secret-0123456789abcdef-0123456789abcdef',revision:'abc123',
 fetchImpl:async(url,options)=>{calls.push({url:String(url),options});return {ok:true,status:200};}
});
const beat=await agent.heartbeat();
assert.equal(beat.ok,true);
assert.equal(calls[0].url,'https://control.example.test/api/nodes/node01-sw-prod/heartbeat');
assert.equal(calls[0].options.headers.authorization,'Bearer node-agent-secret-0123456789abcdef-0123456789abcdef');
const heartbeatBody=JSON.parse(calls[0].options.body);
assert.equal(heartbeatBody.runtime,'NODE01-SW');
assert.equal(heartbeatBody.revision,'abc123');
await agent.stop();
assert.equal(agent.getState().running,false);
assert.throws(()=>createOutboundHeartbeatAgent({}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'https://control.example.test',nodeId:'node01',token:'short-agent-token'}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'http://control.example.test',nodeId:'node01',token:'secret'}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'https://user:password@control.example.test',nodeId:'node01',token:'secret'}),/CONFIGURATION_INVALID/);
assert.throws(()=>createOutboundHeartbeatAgent({baseUrl:'https://control.example.test',nodeId:'../other-node',token:'secret'}),/CONFIGURATION_INVALID/);

const remoteCalls=[];
let claimed=false,executed=0;
const remoteAgent=createOutboundHeartbeatAgent({
 baseUrl:'https://control.example.test',nodeId:'node01-sw-prod',token:'node-agent-secret-0123456789abcdef-0123456789abcdef',
 fetchImpl:async(url,options)=>{
  const path=new URL(String(url)).pathname;remoteCalls.push({path,options});
  if(path.endsWith('/heartbeat'))return {ok:true,status:200};
  if(path.endsWith('/jobs/claim')){
   if(claimed)return {ok:true,status:200,json:async()=>({job:null})};
   claimed=true;
   return {ok:true,status:200,json:async()=>({job:{id:'remote-job-1',task:'workspace.create',input:{name:'alpha'}}})};
  }
  if(path.endsWith('/remote-job-1/complete'))return {ok:true,status:200};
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
