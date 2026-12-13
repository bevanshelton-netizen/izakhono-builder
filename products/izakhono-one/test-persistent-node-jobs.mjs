import assert from 'node:assert/strict';
import { createPersistentNodeJobs } from './services/persistent-node-jobs.mjs';

const nodes=new Map([['node-a',{node_id:'node-a',state:'ready',health:'healthy',security_posture:'ready',last_seen_at:new Date().toISOString()}]]);
const jobs=new Map(); const events=[];
const store={
 contract:{persistence:'supabase'},
 async read(id){return {ok:true,node:nodes.get(id)||null};},
 async activateJob(id,status){const j=jobs.get(id);if(!j||j.status!=='submitted')return {ok:true,job:null};j.status=status;return {ok:true,job:j}},
 async createJob(row){const existing=[...jobs.values()].find(j=>j.node_id===row.node_id&&row.idempotency_key&&j.idempotency_key===row.idempotency_key);if(existing)return {ok:true,job:existing,duplicate:true};const job={...row,id:String(jobs.size+1),created_at:new Date().toISOString()};jobs.set(job.id,job);return {ok:true,job,duplicate:false};},
 async approveJob(id,actor){const j=jobs.get(id);if(!j||j.status!=='awaiting_approval')return {ok:true,job:null};j.status='queued';j.approved_by=actor;return {ok:true,job:j};},
 async cancelJob(id){const j=jobs.get(id);if(!j||!['submitted','awaiting_approval','queued'].includes(j.status))return {ok:true,job:null};j.status='cancelled';return {ok:true,job:j};},
 async listJobs(){return {ok:true,jobs:[...jobs.values()]}},
 async getJob(id){return {ok:true,job:jobs.get(id)||null}},
 async appendJobEvent(e){events.push(e);return {ok:true}},
 async claimJob(nodeId,owner){const j=[...jobs.values()].find(x=>x.node_id===nodeId&&x.status==='queued');if(!j)return {ok:true,job:null};j.status='running';j.lease_owner=owner;j.attempts=1;return {ok:true,job:j}},
 async finishJob(id,nodeId,owner,outcome){const j=jobs.get(id);if(!j||j.node_id!==nodeId||j.lease_owner!==owner||j.status!=='running')return {ok:true,job:null};Object.assign(j,outcome);return {ok:true,job:j}}
};
const api=createPersistentNodeJobs({store,controlToken:'owner-secret'});
const auth={authorization:'Bearer owner-secret'};
let r=await api.submit({}, {node_id:'node-a',task:'node.inspect'});
assert.equal(r.status,401);
r=await api.submit(auth,{node_id:'node-a',task:'shell.exec',input:{command:'id'}});
assert.equal(r.status,400);
r=await api.submit(auth,{node_id:'node-a',task:'node.inspect',idempotency_key:'inspect-1'});
assert.equal(r.ok,true); assert.equal(r.job.status,'queued');
const duplicate=await api.submit(auth,{node_id:'node-a',task:'node.inspect',idempotency_key:'inspect-1'});
assert.equal(duplicate.duplicate,true);
const mutating=await api.submit(auth,{node_id:'node-a',task:'workspace.create',input:{name:'safe_workspace'}});
assert.equal(mutating.ok,true); assert.equal(mutating.job.status,'awaiting_approval');
const denied=await api.approve({}, {job_id:mutating.job.id}); assert.equal(denied.status,401);
const approved=await api.approve(auth,{job_id:mutating.job.id}); assert.equal(approved.ok,true); assert.equal(approved.job.status,'queued');
const badName=await api.submit(auth,{node_id:'node-a',task:'workspace.create',input:{name:'../../etc'}});
assert.equal(badName.status,400);
const offline=await api.submit(auth,{node_id:'missing',task:'node.inspect'});
assert.equal(offline.status,409);
const unauthorizedClaim=await api.claim({}, {node_id:'node-a'}); assert.equal(unauthorizedClaim.status,401);
const claimed=await api.claim({authorization:'Bearer node-agent-secret'},{node_id:'node-a'}); assert.equal(claimed.status,401);
const nodeApi=createPersistentNodeJobs({store,controlToken:'owner-secret',nodeTokens:JSON.stringify({'node-a':'node-agent-secret'})});
const lease=await nodeApi.claim({authorization:'Bearer node-agent-secret'},{node_id:'node-a',agent_instance:'agent-1'}); assert.equal(lease.ok,true); assert.equal(lease.job.status,'running');
const completed=await nodeApi.complete({authorization:'Bearer node-agent-secret'},{node_id:'node-a',job_id:lease.job.id,agent_instance:'agent-1',status:'succeeded',result:{ok:true}}); assert.equal(completed.ok,true); assert.equal(completed.job.status,'succeeded');
const wrongLease=await nodeApi.complete({authorization:'Bearer node-agent-secret'},{node_id:'node-a',job_id:lease.job.id,agent_instance:'other-agent',status:'succeeded'}); assert.equal(wrongLease.status,409);
const listed=await api.list(auth,{}); assert.equal(listed.jobs.length,2);
const fetched=await api.get(auth,{job_id:'1'}); assert.equal(fetched.job.task,'node.inspect');
assert.ok(events.some(e=>e.event_type==='job.approval_authorized'));
console.log('PERSISTENT_NODE_JOBS_TEST=PASS');
