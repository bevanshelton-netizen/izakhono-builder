import assert from 'node:assert/strict';
import { createPersistentNodeJobs } from './services/persistent-node-jobs.mjs';

const nodes=new Map([['node-a',{node_id:'node-a',state:'ready',health:'healthy',security_posture:'ready'}]]);
const jobs=new Map(); const events=[];
const store={
 contract:{persistence:'supabase'},
 async read(id){return {ok:true,node:nodes.get(id)||null};},
 async createJob(row){const existing=[...jobs.values()].find(j=>j.node_id===row.node_id&&row.idempotency_key&&j.idempotency_key===row.idempotency_key);if(existing)return {ok:true,job:existing,duplicate:true};const job={...row,id:String(jobs.size+1),created_at:new Date().toISOString()};jobs.set(job.id,job);return {ok:true,job,duplicate:false};},
 async approveJob(id,actor){const j=jobs.get(id);if(!j||j.status!=='awaiting_approval')return {ok:true,job:null};j.status='queued';j.approved_by=actor;return {ok:true,job:j};},
 async cancelJob(id){const j=jobs.get(id);if(!j||!['submitted','awaiting_approval','queued'].includes(j.status))return {ok:true,job:null};j.status='cancelled';return {ok:true,job:j};},
 async listJobs(){return {ok:true,jobs:[...jobs.values()]}},
 async getJob(id){return {ok:true,job:jobs.get(id)||null}},
 async appendJobEvent(e){events.push(e);return {ok:true}}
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
const listed=await api.list(auth,{}); assert.equal(listed.jobs.length,2);
const fetched=await api.get(auth,{job_id:'1'}); assert.equal(fetched.job.task,'node.inspect');
assert.ok(events.some(e=>e.event_type==='job.approved'));
console.log('PERSISTENT_NODE_JOBS_TEST=PASS');
