import assert from "node:assert/strict";
import worker from "./worker-persistent";
import {sha256} from "./security";

async function main(){

const token="test-iro-control-plane-bearer-token";
let row:{report_json:string;checked_at:string;received_at:string;status:string}|null=null;
class Statement{
 values:unknown[]=[];
 constructor(private sql:string){}
 bind(...values:unknown[]){this.values=values;return this;}
 async first(){
  if(this.sql.includes("SELECT report_json"))return row;
  if(this.sql.includes("SELECT 1 AS ok"))return {ok:1};
  if(this.sql.includes("sqlite_master")&&this.sql.includes("iro_recovery_status"))return {name:"iro_recovery_status"};
  return null;
 }
 async run(){
  if(this.sql.includes("INSERT INTO iro_recovery_status")){
   row={report_json:String(this.values[0]),checked_at:String(this.values[1]),received_at:String(this.values[2]),status:String(this.values[3])};
  }
  return {success:true};
 }
}
const env={DB:{prepare:(sql:string)=>new Statement(sql)},REGISTRY_TOKEN_SHA256:await sha256(token),APP_ENV:"test"};
async function call(path:string,method="GET",body?:unknown,bearer=token){
 return worker.fetch(new Request("https://registry.example.test"+path,{
  method,headers:{...(bearer?{authorization:"Bearer "+bearer}:{}),...(body?{"content-type":"application/json"}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 }),env as never);
}
const health=await call("/healthz");\nassert.equal(health.status,200);\nassert.equal((await health.json() as any).iroStatusStore,"ready");\nconst unauthorized=await call("/control-plane/status","GET",undefined,"wrong-token");
assert.equal(unauthorized.status,401);
const empty=await call("/control-plane/status");
assert.equal(empty.status,200);
assert.equal((await empty.json() as any).recovery.status,"unconfigured");
const now=new Date();
const report={schema:"izakhono.iro.diagnostics",version:1,status:"ready",checkedAt:now.toISOString(),summary:{total:2,passed:2,failed:0},checks:[{name:"storage:primary",status:"pass"},{name:"recovery-point:latest",status:"pass"}]};
const posted=await call("/control-plane/recovery-status","POST",report);
assert.equal(posted.status,200);
assert.equal((await posted.json() as any).capabilities.find((item:any)=>item.id==="backup").status,"ready");
const read=await call("/control-plane/status");
assert.equal((await read.json() as any).recovery.status,"ready");
const stale={...report,checkedAt:new Date(Date.now()-16*60*1000).toISOString()};
const rejected=await call("/control-plane/recovery-status","POST",stale);
assert.equal(rejected.status,400);
const noSecret=await worker.fetch(new Request("https://registry.example.test/control-plane/status"),{DB:env.DB,APP_ENV:"test"} as never);
assert.equal(noSecret.status,503);
console.log("IRO persistent control-plane API tests: PASS");

}
main().catch(error=>{console.error(error);process.exitCode=1;});
