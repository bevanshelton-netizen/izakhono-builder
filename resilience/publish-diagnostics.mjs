import { readFile } from "node:fs/promises";

const MAX_AGE_MS=15*60*1000;
const FUTURE_TOLERANCE_MS=60*1000;

function validateForPublish(report,now=new Date()){
 if(!report||typeof report!=="object"||Array.isArray(report))throw new Error("diagnostics report must be an object");
 if(report.schema!=="izakhono.iro.diagnostics"||report.version!==1)throw new Error("unsupported diagnostics report schema");
 const checked=Date.parse(report.checkedAt);
 if(!Number.isFinite(checked)||checked>now.getTime()+FUTURE_TOLERANCE_MS||now.getTime()-checked>MAX_AGE_MS)throw new Error("diagnostics report is stale or future-dated");
 const summary=report.summary,checks=report.checks;
 if(!summary||!Array.isArray(checks)||!Number.isSafeInteger(summary.total)||!Number.isSafeInteger(summary.passed)||!Number.isSafeInteger(summary.failed)||
    summary.total!==checks.length||summary.total!==summary.passed+summary.failed)throw new Error("diagnostics summary is inconsistent");
 const names=new Set();
 let passed=0,failed=0;
 for(const check of checks){
  if(!check||typeof check.name!=="string"||!check.name||names.has(check.name)||(check.status!=="pass"&&check.status!=="fail"))throw new Error("diagnostics check is invalid");
  names.add(check.name);if(check.status==="pass")passed++;else failed++;
 }
 if(passed!==summary.passed||failed!==summary.failed)throw new Error("diagnostics outcomes do not match summary");
 const expected=checks.length===0?"unconfigured":failed===0?"ready":"degraded";
 if(report.status!==expected)throw new Error("diagnostics overall status does not match check outcomes");
 return report;
}

export async function publishIroDiagnostics({report,endpoint,token,fetchImpl=fetch,clock=()=>new Date()}){
 const valid=validateForPublish(report,clock());
 if(typeof endpoint!=="string"||!endpoint.trim())throw new Error("IRO_CONTROL_PLANE_URL is required");
 if(typeof token!=="string"||token.length<16)throw new Error("REGISTRY_TOKEN is required");
 const url=new URL(endpoint);
 if(url.protocol!=="https:"&&url.hostname!=="localhost"&&url.hostname!=="127.0.0.1")throw new Error("control-plane endpoint must use HTTPS");
 if(url.username||url.password||url.search||url.hash)throw new Error("control-plane endpoint must not contain credentials, query or fragment");
 url.pathname=url.pathname.replace(/\/$/,"")+"/control-plane/recovery-status";
 const response=await fetchImpl(url,{method:"POST",redirect:"error",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(valid)});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok||payload.ok!==true||payload.accepted!==true)throw new Error("control-plane rejected IRO report (HTTP "+response.status+")");
 return {accepted:true,status:valid.status,checkedAt:valid.checkedAt,endpoint:url.origin+url.pathname};
}

async function main(){
 const file=process.env.IRO_DIAGNOSTICS_FILE;
 if(!file)throw new Error("IRO_DIAGNOSTICS_FILE is required");
 const report=JSON.parse(await readFile(file,"utf8"));
 const result=await publishIroDiagnostics({report,endpoint:process.env.IRO_CONTROL_PLANE_URL,token:process.env.REGISTRY_TOKEN});
 process.stdout.write(JSON.stringify(result)+"\n");
}
if(import.meta.url===new URL(process.argv[1]||"", "file://").href) {
 main().catch(error=>{process.stderr.write((error instanceof Error?error.message:"IRO publish failed")+"\n");process.exitCode=1;});
}
