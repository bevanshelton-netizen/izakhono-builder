import {strict as assert} from 'node:assert';
import {WORKERS,WORKER_INDEX} from './workers';
import {classifyBuilderIssue} from './builder-queue';
import {evaluateWorkerPolicy} from './workers';
import {workerExecutorReadiness} from './worker-supervisor';

const unavailable=workerExecutorReadiness();
assert.equal(unavailable.ready,false);
assert.equal(unavailable.reason,"runtime_executor_not_configured");
assert.deepEqual(unavailable.requiredConfiguration,["GITHUB_TOKEN","BUILD_ALLOWED_REPOSITORIES"]);
const available=workerExecutorReadiness({"build-worker":async()=>({summary:"ok",checks:[{name:"typecheck",passed:true,detail:"ok"}]})});
assert.equal(available.ready,true);
assert.equal(available.provider,"github-actions-read-only");
assert.deepEqual(available.requiredConfiguration,[]);

const ids=WORKERS.map(w=>w.id);
assert.equal(new Set(ids).size,ids.length,'worker IDs must be unique');
assert.ok(WORKER_INDEX['task-dispatcher']);
assert.ok(WORKER_INDEX['build-worker']);
assert.ok(WORKER_INDEX['deployment-worker']);
assert.ok(WORKER_INDEX['provision-worker']);

const control=classifyBuilderIssue({number:359,title:'P0: Build IZAKHONO Control Plane',state:'open'});
assert.equal(control.workerId,'portfolio-orchestrator');
assert.equal(control.risk,'medium');
assert.equal(control.humanGate,'infrastructure_change');

const dispatch=classifyBuilderIssue({number:367,title:'WORKER SUPERVISOR: route outstanding IZAKHONO jobs to completion',state:'open'});
assert.equal(dispatch.workerId,'task-dispatcher');
assert.deepEqual(dispatch.dependencyIds,['359']);

const domain=classifyBuilderIssue({number:337,title:'IZAKHONO Domain live MVP',state:'open'});
assert.equal(domain.workerId,'provision-worker');
assert.equal(domain.risk,'high');
assert.equal(domain.humanGate,'domain_registration');

for(const worker of WORKERS){
  assert.equal(worker.reversible,true,`${worker.id} must remain reversible`);
  assert.ok(worker.inputs.includes('job_input'),`${worker.id} missing job_input`);
  assert.ok(worker.outputs.includes('job_output'),`${worker.id} missing job_output`);
  if(worker.risk==='high') assert.ok(worker.humanGate,`${worker.id} high-risk worker requires a human gate`);
}

console.log(`worker supervisor contract tests: ok (${WORKERS.length} workers)`);

assert.equal(evaluateWorkerPolicy('build-worker','low').allowed,true);
assert.equal(evaluateWorkerPolicy('deployment-worker','low').allowed,false,'high-risk deployment worker must be gated');
assert.equal(evaluateWorkerPolicy('build-worker','high').allowed,false,'high-risk jobs must be gated');
assert.equal(evaluateWorkerPolicy('missing-worker','low').allowed,false,'unknown workers must fail closed');
