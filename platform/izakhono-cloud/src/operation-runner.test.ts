import assert from 'node:assert/strict';
import {CloudOperationRunner, type CloudComputeExecutor} from './operation-runner.js';
import type {PgClaimedWork, PgInstance} from './postgres-repository.js';

const instance:PgInstance={id:'vm_1',organization_id:'org_izakhono',project_id:'prj_1',name:'web-1',profile_id:'small',vcpu:1,memory_mb:1024,disk_gb:20,image:'ubuntu@sha256:'+'a'.repeat(64),state:'requested',adapter:'pending'};
const work:PgClaimedWork={operation:{id:'op_1',organization_id:'org_izakhono',project_id:'prj_1',kind:'compute.instance.create',status:'running',resource_id:'vm_1',attempts:1,lease_owner:'worker-test'},instance};
async function main(){
  let completed:any[]=[];
  const repo={claimNextOperation:async()=>work,completeOperation:async(...args:any[])=>{completed.push(args);}};
  const executor:CloudComputeExecutor={name:'test-executor',create:async()=>{},delete:async()=>{}};
  const runner=new CloudOperationRunner(repo as any,executor,{workerId:'worker-test'});
  const result=await runner.runOnce();
  assert.deepEqual(result,{claimed:true,operationId:'op_1',status:'succeeded'});
  assert.equal(completed.length,1);
  assert.deepEqual(completed[0][2],{ok:true,instanceState:'running',adapter:'test-executor'});

  completed=[];
  const failedExecutor:CloudComputeExecutor={name:'test-executor',create:async()=>{throw Object.assign(new Error('temporary host fault'),{code:'host_busy',retryable:true});},delete:async()=>{}};
  const failedRunner=new CloudOperationRunner(repo as any,failedExecutor,{workerId:'worker-test'});
  const failed=await failedRunner.runOnce();
  assert.equal(failed.status,'queued');
  assert.equal(completed[0][2].code,'host_busy');
  assert.equal(completed[0][3],true);

  const emptyRunner=new CloudOperationRunner({claimNextOperation:async()=>null,completeOperation:async()=>{}} as any,executor,{workerId:'worker-test'});
  assert.deepEqual(await emptyRunner.runOnce(),{claimed:false});
  console.log('IZAKHONO CLOUD operation runner tests passed');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
