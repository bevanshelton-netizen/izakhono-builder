import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const dir=await mkdtemp(join(tmpdir(),'ikh-node-control-'));
const port=19000+Math.floor(Math.random()*10000);
const env={...process.env,PORT:String(port),HOST:'127.0.0.1',NODE_CONTROL_STORE:join(dir,'state.json'),NODE_CONTROL_ADMIN_TOKEN:'admin-test-secret',NODE_CONTROL_BOOTSTRAP_TOKEN:'bootstrap-test-secret'};
const server=spawn(process.execPath,['server.mjs'],{cwd:new URL('.',import.meta.url),env,stdio:'ignore'});
const base='http://127.0.0.1:'+port;
const call=async(path,options={})=>{const r=await fetch(base+path,options);return {status:r.status,body:await r.json()};};
try{
  let ready=false;
  for(let i=0;i<40;i++){try{const r=await call('/health');if(r.body.ok){ready=true;break;}}catch{}await delay(100);}
  assert.equal(ready,true,'control plane starts');
  assert.equal((await call('/api/v1/admin/nodes')).status,401,'admin API is protected');
  const enrolled=await call('/api/v1/nodes/enroll',{method:'POST',headers:{'content-type':'application/json','x-bootstrap-token':'bootstrap-test-secret'},body:JSON.stringify({name:'test-node',platform:'linux',arch:'x64'})});
  assert.equal(enrolled.status,201); const {node,credentials}=enrolled.body;
  const headers={authorization:'Bearer '+credentials.token};
  const queued=await call('/api/v1/admin/jobs',{method:'POST',headers:{...headers,authorization:'Bearer admin-test-secret','content-type':'application/json'},body:JSON.stringify({nodeId:node.id,action:'health.snapshot'})});
  assert.equal(queued.status,202);
  const jobs=await call('/api/v1/agent/jobs',{headers}); assert.equal(jobs.status,200); assert.equal(jobs.body.jobs.length,1);
  const job=jobs.body.jobs[0];
  const {createHmac}=await import('node:crypto');
  const sign=value=>createHmac('sha256',Buffer.from(credentials.signingSecret,'base64')).update(JSON.stringify(value)).digest('hex');
  const issued={id:job.id,action:job.action,payload:job.payload,issuedAt:job.issuedAt};
  assert.equal(job.signature,sign(issued),'job is signed');
  const result={hostname:'test-node',cpuCount:4,capturedAt:new Date().toISOString()};
  const completedAt=new Date().toISOString(), unsigned={id:job.id,status:'succeeded',result,completedAt};
  const posted=await call('/api/v1/agent/jobs/'+job.id+'/result',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({...unsigned,signature:sign(unsigned)})});
  assert.equal(posted.status,200);
  const nodes=await call('/api/v1/admin/nodes',{headers:{authorization:'Bearer admin-test-secret'}});
  assert.equal(nodes.body.nodes[0].lastHealth.hostname,'test-node');
  const rejected=await call('/api/v1/admin/jobs',{method:'POST',headers:{authorization:'Bearer admin-test-secret','content-type':'application/json'},body:JSON.stringify({nodeId:node.id,action:'shell.exec',payload:{command:'whoami'}})});
  assert.equal(rejected.status,400,'arbitrary shell execution is rejected');
  console.log('PASS control-plane startup, protected admin API, enrollment, job signing, result verification, health persistence and unsafe-action rejection');
}finally{server.kill('SIGTERM');await rm(dir,{recursive:true,force:true});}
