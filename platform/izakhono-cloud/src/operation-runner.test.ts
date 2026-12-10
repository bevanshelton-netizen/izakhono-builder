import assert from 'node:assert/strict';
import {CloudOperationRunner, type CloudComputeExecutor} from './operation-runner.js';
import type {PgClaimedWork, PgInstance} from './postgres-repository.js';

const instance:PgInstance={id:'vm_1',organization_id:'org_izakhono',project_id:'prj_1',name:'web-1',profile_id:'small',vcpu:1,memory_mb:1024,disk_gb:20,image:'ubuntu@sha256:'+'a'.repeat(64),state:'requested',adapter:'pending'};
const createWork:PgClaimedWork={operation:{id:'op_1',organization_id:'org_izakhono',project_id:'prj_1',kind:'compute.instance.create',status:'running',resource_id:'vm_1',attempts:1,lease_owner:'worker-test'},instance};
const deleteWork:PgClaimedWork={operation:{...createWork.operation,id:'op_delete',kind:'compute.instance.delete'},instance:{...instance,state:'deleting'}};
async function main(){
  let completed:any[]=[];
  let claimed:PgClaimedWork|null=createWork;
  let persistedStatus:'succeeded'|'queued'|'failed'='succeeded';
  const repo={
    claimNextOperation:async()=>claimed,
    renewOperationLease:async()=>true,
    completeOperation:async(...args:any[])=>{completed.push(args);return persistedStatus;}
  };
  let created=0,deleted=0;
  const executor:CloudComputeExecutor={name:'test-executor',create:async(input)=>{created++;assert.equal(input.id,instance.id);},delete:async()=>{deleted++;}};
  const runner=new CloudOperationRunner(repo as any,executor,{workerId:'worker-test'});
  assert.deepEqual(await runner.runOnce(),{claimed:true,operationId:'op_1',status:'succeeded'});
  assert.equal(created,1);
  assert.deepEqual(completed[0][2],{ok:true,instanceState:'running',adapter:'test-executor'});

  completed=[];claimed=deleteWork;
  assert.deepEqual(await runner.runOnce(),{claimed:true,operationId:'op_delete',status:'succeeded'});
  assert.equal(deleted,1);
  assert.deepEqual(completed[0][2],{ok:true,instanceState:'deleted',adapter:'test-executor'});

  completed=[];claimed=createWork;persistedStatus='queued';
  const failedExecutor:CloudComputeExecutor={name:'test-executor',create:async()=>{throw Object.assign(new Error('temporary host fault'),{code:'host_busy',retryable:true});},delete:async()=>{}};
  const failedRunner=new CloudOperationRunner(repo as any,failedExecutor,{workerId:'worker-test'});
  const failed=await failedRunner.runOnce();
  assert.equal('status' in failed && failed.status==='queued',true);
  assert.equal(completed[0][2].code,'host_busy');
  assert.equal(completed[0][3],true);

  completed=[];persistedStatus='failed';
  const exhausted=await failedRunner.runOnce();
  assert.equal('status' in exhausted && exhausted.status,'failed','runner must report retry exhaustion returned by the repository');

  completed=[];persistedStatus='failed';
  const terminalExecutor:CloudComputeExecutor={name:'test-executor',create:async()=>{throw Object.assign(new Error('invalid host request'),{code:'invalid_request',retryable:false});},delete:async()=>{}};
  const terminalRunner=new CloudOperationRunner(repo as any,terminalExecutor,{workerId:'worker-test'});
  const terminal=await terminalRunner.runOnce();assert.equal('status' in terminal && terminal.status,'failed');
  assert.equal(completed[0][3],false);

  claimed=null;
  assert.deepEqual(await runner.runOnce(),{claimed:false});
  console.log('IZAKHONO CLOUD operation runner tests passed');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
