/**
 * IZAKHONO Sovereign Platform Stack
 *
 * Provider-neutral composition planner for the services every generated app
 * needs underneath it. This is a planning/control-plane contract, not a claim
 * that every adapter is already operational in production.
 */
export type PlatformServiceId =
  | "app-runtime" | "edge-routing" | "database" | "identity" | "file-storage"
  | "security" | "payments" | "ai-runtime" | "notifications" | "search"
  | "observability" | "backup-recovery";
export type ServiceMaturity = "foundation_exists" | "adapter_required" | "planned";
export interface PlatformService {
  id: PlatformServiceId; label: string; maturity: ServiceMaturity;
  dependsOn: PlatformServiceId[]; owner: "izakhono"; purpose: string;
}
export const PLATFORM_SERVICES: Record<PlatformServiceId, PlatformService> = {
  "app-runtime": { id:"app-runtime",label:"Application runtime",maturity:"foundation_exists",dependsOn:[],owner:"izakhono",purpose:"Runs generated applications and server-side workflows." },
  "edge-routing": { id:"edge-routing",label:"Edge routing and domains",maturity:"foundation_exists",dependsOn:["app-runtime"],owner:"izakhono",purpose:"Routes traffic and manages domain and TLS lifecycle through owned adapters." },
  database: { id:"database",label:"Database and data services",maturity:"foundation_exists",dependsOn:["app-runtime"],owner:"izakhono",purpose:"Provides isolated application data, schema migrations and query access." },
  identity: { id:"identity",label:"Identity and access",maturity:"adapter_required",dependsOn:["database"],owner:"izakhono",purpose:"Provides registration, authentication, sessions, roles and tenant membership." },
  "file-storage": { id:"file-storage",label:"File and object storage",maturity:"foundation_exists",dependsOn:["app-runtime"],owner:"izakhono",purpose:"Stores private uploads, generated files, media and customer documents." },
  security: { id:"security",label:"FORTRESS security and governance",maturity:"foundation_exists",dependsOn:["identity","database"],owner:"izakhono",purpose:"Enforces tenant boundaries, least privilege, audit evidence and release gates." },
  payments: { id:"payments",label:"Payments and commerce",maturity:"foundation_exists",dependsOn:["identity","database","security"],owner:"izakhono",purpose:"Reuses IZAKHONO Pay, iKhokha provider, webhook guard, ledger and reconciliation foundations; tenant gateway configuration must still be verified server-side." },
  "ai-runtime": { id:"ai-runtime",label:"AI and automation",maturity:"foundation_exists",dependsOn:["app-runtime","security"],owner:"izakhono",purpose:"Runs policy-governed model and agent workflows with private-by-default routing." },
  notifications: { id:"notifications",label:"Notifications and messaging",maturity:"adapter_required",dependsOn:["identity","security"],owner:"izakhono",purpose:"Delivers transactional messages through approved adapters." },
  search: { id:"search",label:"Search and discovery",maturity:"adapter_required",dependsOn:["database","security"],owner:"izakhono",purpose:"Provides tenant-scoped full-text and structured search." },
  observability: { id:"observability",label:"Monitoring and diagnostics",maturity:"planned",dependsOn:["app-runtime","security"],owner:"izakhono",purpose:"Collects privacy-minimised logs, health signals and diagnostics." },
  "backup-recovery": { id:"backup-recovery",label:"Backup and disaster recovery",maturity:"planned",dependsOn:["database","file-storage","security"],owner:"izakhono",purpose:"Creates verified backups and tested restore paths for application data." },
};
export type ApplicationKind = "website"|"mobile-app"|"business-system"|"marketplace"|"education"|"commerce"|"enterprise";
export interface PlatformStackRequest {
  applicationId:string; tenantId:string; kind:ApplicationKind;
  features?:PlatformServiceId[]; paymentGatewayConfigured?:boolean; productionRelease?:boolean;
}
export interface PlatformStackPlan {
  applicationId:string; tenantId:string; kind:ApplicationKind;
  services:PlatformService[]; executionOrder:PlatformServiceId[];
  readiness:"foundation_only"|"adapters_required"|"blocked"; blockers:string[];
  approvalRequired:boolean;
  securityDefaults:{tenantIsolation:true;privateFiles:true;leastPrivilege:true;auditTrail:true;secretsInBrowser:false;publicReleaseByDefault:false};
}
export class PlatformStackError extends Error {
  constructor(message:string,public readonly code:string){super(message);this.name="PlatformStackError";}
}
const BASE_SERVICES:PlatformServiceId[]=["app-runtime","edge-routing","database","identity","file-storage","security","backup-recovery"];
function topologicalOrder(selected:Set<PlatformServiceId>):PlatformServiceId[]{
  const visiting=new Set<PlatformServiceId>(),visited=new Set<PlatformServiceId>(),result:PlatformServiceId[]=[];
  const visit=(id:PlatformServiceId):void=>{
    if(visited.has(id))return;
    if(visiting.has(id))throw new PlatformStackError(`Dependency cycle detected at ${id}.`,"DEPENDENCY_CYCLE");
    visiting.add(id);
    for(const dependency of PLATFORM_SERVICES[id].dependsOn){
      if(!selected.has(dependency))throw new PlatformStackError(`Service ${id} is missing required dependency ${dependency}.`,"MISSING_DEPENDENCY");
      visit(dependency);
    }
    visiting.delete(id);visited.add(id);result.push(id);
  };
  for(const id of selected)visit(id);
  return result;
}
export function createPlatformStackPlan(request:PlatformStackRequest):PlatformStackPlan{
  if(!request.applicationId.trim()||!request.tenantId.trim())throw new PlatformStackError("Application and tenant identifiers are required.","INVALID_SCOPE");
  const selected=new Set<PlatformServiceId>([...BASE_SERVICES,...(request.features??[])]);
  if(selected.has("payments")&&!request.paymentGatewayConfigured)selected.delete("payments");
  const executionOrder=topologicalOrder(selected),services=executionOrder.map(id=>PLATFORM_SERVICES[id]);
  const blockers=services.filter(s=>s.maturity!=="foundation_exists").map(s=>`${s.label}: ${s.maturity.replaceAll("_"," ")}`);
  if(request.features?.includes("payments")&&!request.paymentGatewayConfigured)blockers.push("Payments requested but no approved gateway adapter is configured.");
  const hasPlanned=services.some(s=>s.maturity==="planned"),hasAdapterWork=services.some(s=>s.maturity==="adapter_required");
  const readiness=hasPlanned&&request.productionRelease?"blocked":hasPlanned||hasAdapterWork||blockers.length?"adapters_required":"foundation_only";
  return {
    applicationId:request.applicationId,tenantId:request.tenantId,kind:request.kind,services,executionOrder,readiness,blockers,
    approvalRequired:Boolean(request.productionRelease)||selected.has("payments")||selected.has("notifications"),
    securityDefaults:{tenantIsolation:true,privateFiles:true,leastPrivilege:true,auditTrail:true,secretsInBrowser:false,publicReleaseByDefault:false},
  };
}
