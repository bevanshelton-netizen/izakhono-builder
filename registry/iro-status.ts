export type IroCheck={name:string;status:"pass"|"fail";error?:string;[key:string]:unknown};
export type IroDiagnosticsReport={
 schema:"izakhono.iro.diagnostics";
 version:1;
 status:"ready"|"degraded"|"unconfigured";
 checkedAt:string;
 summary:{total:number;passed:number;failed:number};
 checks:IroCheck[];
};
export type IroRecoveryStatus={
 status:"ready"|"degraded"|"unconfigured";
 checkedAt?:string;
 receivedAt?:string;
 summary:{total:number;passed:number;failed:number};
 checks:IroCheck[];
 stale:boolean;
 reason?:string;
};

const MAX_AGE_MS=15*60*1000;
const FUTURE_TOLERANCE_MS=60*1000;
const safeCount=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;

export function validateIroDiagnosticsReport(input:unknown,now=new Date()):IroDiagnosticsReport{
 if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("IRO report must be an object");
 const value=input as Record<string,unknown>;
 if(value.schema!=="izakhono.iro.diagnostics"||value.version!==1)throw new Error("unsupported IRO diagnostics schema");
 if(!["ready","degraded","unconfigured"].includes(String(value.status)))throw new Error("invalid IRO diagnostics status");
 if(typeof value.checkedAt!=="string")throw new Error("IRO checkedAt is required");
 const checked=Date.parse(value.checkedAt),current=now.getTime();
 if(!Number.isFinite(checked)||checked>current+FUTURE_TOLERANCE_MS||current-checked>MAX_AGE_MS)throw new Error("IRO diagnostics report is stale or future-dated");
 if(!value.summary||typeof value.summary!=="object"||Array.isArray(value.summary))throw new Error("IRO summary is required");
 const summary=value.summary as Record<string,unknown>;
 if(!safeCount(summary.total)||!safeCount(summary.passed)||!safeCount(summary.failed)||
    Number(summary.total)!==Number(summary.passed)+Number(summary.failed))throw new Error("IRO summary counts are inconsistent");
 if(!Array.isArray(value.checks)||value.checks.length!==Number(summary.total)||value.checks.length>500)throw new Error("IRO checks do not match summary total");
 const names=new Set<string>();
 const checks:IroCheck[]=value.checks.map((entry)=>{
  if(!entry||typeof entry!=="object"||Array.isArray(entry))throw new Error("invalid IRO check");
  const item=entry as Record<string,unknown>;
  if(typeof item.name!=="string"||!item.name.trim()||item.name.length>120||names.has(item.name))throw new Error("invalid or duplicate IRO check name");
  if(item.status!=="pass"&&item.status!=="fail")throw new Error("invalid IRO check status");
  names.add(item.name);
  return {name:item.name,status:item.status,...typeof item.error==="string"?{error:item.error.slice(0,500)}:{}};
 });
 const passed=checks.filter(c=>c.status==="pass").length,failed=checks.length-passed;
 if(passed!==Number(summary.passed)||failed!==Number(summary.failed))throw new Error("IRO check outcomes do not match summary");
 const expected=checks.length===0?"unconfigured":failed===0?"ready":"degraded";
 if(value.status!==expected)throw new Error("IRO overall status does not match check outcomes");
 return {schema:"izakhono.iro.diagnostics",version:1,status:expected,checkedAt:new Date(checked).toISOString(),summary:{total:checks.length,passed,failed},checks};
}

export function evaluateIroRecoveryStatus(report:IroDiagnosticsReport|null,receivedAt?:string,now=new Date()):IroRecoveryStatus{
 if(!report)return {status:"unconfigured",summary:{total:0,passed:0,failed:0},checks:[],stale:false,reason:"no_report_received"};
 const checked=Date.parse(report.checkedAt),age=now.getTime()-checked;
 if(!Number.isFinite(checked)||age>MAX_AGE_MS||age< -FUTURE_TOLERANCE_MS){
  return {status:"degraded",checkedAt:report.checkedAt,...receivedAt?{receivedAt}:{},summary:report.summary,checks:report.checks,stale:true,reason:"report_expired"};
 }
 return {status:report.status,checkedAt:report.checkedAt,...receivedAt?{receivedAt}:{},summary:report.summary,checks:report.checks,stale:false};
}
