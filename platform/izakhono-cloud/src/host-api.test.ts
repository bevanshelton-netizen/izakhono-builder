import assert from 'node:assert/strict';
import {createCloudHostApi} from './host-api.js';
import {RepositoryError} from './postgres-repository.js';

async function main(){
  let bootstrapped=false;let projects:any[]=[];
  const repository={
    health:async()=>true,
    bootstrapOwner:async(secret:string,expected:string)=>{if(secret!==expected)throw new RepositoryError('bootstrap_unauthorized','Invalid bootstrap secret',401);if(bootstrapped)throw new RepositoryError('bootstrap_completed','Bootstrap completed',409);bootstrapped=true;return{token:'izk_live_'+'t'.repeat(48),tokenId:'tok_owner'};},
    authenticate:async(token:string)=>token==='izk_live_'+'t'.repeat(48)?{tokenId:'tok_owner',subject:'owner',organizationId:'org_izakhono',permissions:['projects.read','projects.create','compute.instances.read','compute.instances.create','compute.instances.delete','usage.read','tokens.manage'],projectIds:['prj_1']}:null,
    issueToken:async(_principal:any,input:any)=>({token:'izk_live_'+'s'.repeat(48),tokenId:'tok_scoped',expiresAt:'2027-03-01T00:00:00.000Z'}),
    revokeToken:async(_principal:any,tokenId:string)=>{assert.equal(tokenId,'tok_scoped');},
    listProjects:async()=>projects,
    createProject:async(_principal:any,input:any,key:string)=>{assert.ok(key.length>=16);const project={id:'prj_new',organization_id:'org_izakhono',name:input.name,region:input.region||'default'};projects.push(project);return project;},
    issueProjectToken:async(_principal:any,input:any)=>({token:'izk_live_'+'p'.repeat(48),tokenId:'tok_project',expiresAt:'2027-03-04T00:00:00.000Z'}),
    revokeProjectToken:async(_principal:any,tokenId:string)=>{assert.equal(tokenId,'tok_project');},
    listInstances:async()=>[],
    createInstance:async()=>({instance:{id:'vm_new',state:'requested'},operation:{id:'op_new',status:'queued'}}),
    getInstance:async()=>({id:'vm_1'}),
    requestDeleteInstance:async()=>({id:'op_delete',status:'queued'}),
    getOperation:async()=>({id:'op_1',status:'queued'}),
    getUsage:async()=>({projectId:'prj_1',usage:{instances:0}})
  };
  const server=createCloudHostApi({repository:repository as any,bootstrapSecret:'b'.repeat(40),allowedOrigin:'http://127.0.0.1:8787'});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();assert.ok(address&&typeof address==='object');
  const base='http://127.0.0.1:'+address.port;
  try{
    const health=await fetch(base+'/v1/health');assert.equal(health.status,200);assert.equal((await health.json() as any).status,'ok');
    const unauth=await fetch(base+'/v1/projects');assert.equal(unauth.status,401);
    const wrongOrigin=await fetch(base+'/v1/projects',{headers:{origin:'https://attacker.example'}});assert.equal(wrongOrigin.status,403);
    const badBootstrap=await fetch(base+'/v1/admin/bootstrap',{method:'POST',headers:{'x-izk-bootstrap-secret':'wrong'}});assert.equal(badBootstrap.status,401);
    const bootstrap=await fetch(base+'/v1/admin/bootstrap',{method:'POST',headers:{'x-izk-bootstrap-secret':'b'.repeat(40)}});assert.equal(bootstrap.status,201);assert.ok((await bootstrap.json() as any).token);
    const token='izk_live_'+'t'.repeat(48);
    const headers={authorization:'Bearer '+token,'content-type':'application/json','idempotency-key':'project-key-0000001'};
    const issued=await fetch(base+'/v1/admin/tokens',{method:'POST',headers,body:JSON.stringify({subject:'deployment agent',permissions:['projects.read'],project_ids:['prj_1']})});assert.equal(issued.status,201);assert.ok((await issued.json() as any).token);
    const revoked=await fetch(base+'/v1/admin/tokens/tok_scoped',{method:'DELETE',headers:{authorization:'Bearer '+token}});assert.equal(revoked.status,200);
    const created=await fetch(base+'/v1/projects',{method:'POST',headers,body:JSON.stringify({name:'First project'})});assert.equal(created.status,201);
    const listed=await fetch(base+'/v1/projects',{headers:{authorization:'Bearer '+token}});assert.equal(listed.status,200);assert.equal((await listed.json() as any).items.length,1);
    const issued=await fetch(base+'/v1/admin/tokens',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({project_id:'prj_1',subject:'website deployment',permissions:['projects.read','compute.instances.read'],expires_in_days:90})});
    assert.equal(issued.status,201);assert.equal((await issued.json() as any).token,'izk_live_'+'p'.repeat(48));
    const revoked=await fetch(base+'/v1/admin/tokens/tok_project',{method:'DELETE',headers:{authorization:'Bearer '+token}});
    assert.equal(revoked.status,200);assert.equal((await revoked.json() as any).revoked,true);
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
  console.log('IZAKHONO CLOUD native HOST API tests passed');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
