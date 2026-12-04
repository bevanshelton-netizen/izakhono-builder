export type HostStatus='pending_verification'|'ready'|'draining'|'offline'|'quarantined';
export interface HostCapacity { vcpu:number; memoryMb:number; diskGb:number; }
export interface CloudHost {
  id:string; identity:string; region:string; zone:string; failureDomain:string;
  status:HostStatus; verifiedAt:string|null; lastHeartbeatAt:string|null;
  capacity:HostCapacity; reserved:HostCapacity; capabilities:string[];
}
export interface PlacementRequest { projectId:string; region?:string; zone?:string; failureDomainAvoid?:string[]; requiredCapabilities?:string[]; resources:HostCapacity; }
export interface PlacementDecision { hostId:string; reserved:HostCapacity; reason:string; }
export class PlacementError extends Error {
  constructor(public code:'no_capacity'|'unverified_host'|'invalid_request',message:string){super(message);this.name='PlacementError';}
}
const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const fits=(host:CloudHost,request:PlacementRequest)=>host.status==='ready'&&!!host.verifiedAt&&!!host.lastHeartbeatAt&&
  Date.now()-Date.parse(host.lastHeartbeatAt)<=90_000&&
  (!request.region||host.region===request.region)&&(!request.zone||host.zone===request.zone)&&
  !request.failureDomainAvoid?.includes(host.failureDomain)&&
  (request.requiredCapabilities||[]).every(c=>host.capabilities.includes(c))&&
  host.capacity.vcpu-host.reserved.vcpu>=request.resources.vcpu&&
  host.capacity.memoryMb-host.reserved.memoryMb>=request.resources.memoryMb&&
  host.capacity.diskGb-host.reserved.diskGb>=request.resources.diskGb;
export function chooseHost(hosts:CloudHost[],request:PlacementRequest):PlacementDecision{
  const r=request.resources;
  if(!request.projectId||!valid(r.vcpu)||!valid(r.memoryMb)||!valid(r.diskGb)||r.vcpu===0||r.memoryMb===0||r.diskGb===0)
    throw new PlacementError('invalid_request','Project and positive integer resource requirements are required');
  const candidates=hosts.filter(h=>fits(h,request)).sort((a,b)=>{
    const score=(h:CloudHost)=>((h.capacity.vcpu-h.reserved.vcpu-r.vcpu)/Math.max(h.capacity.vcpu,1))+
      ((h.capacity.memoryMb-h.reserved.memoryMb-r.memoryMb)/Math.max(h.capacity.memoryMb,1))+
      ((h.capacity.diskGb-h.reserved.diskGb-r.diskGb)/Math.max(h.capacity.diskGb,1));
    return score(a)-score(b)||a.id.localeCompare(b.id);
  });
  const host=candidates[0];
  if(!host)throw new PlacementError('no_capacity','No verified, healthy host has sufficient unreserved capacity');
  return{hostId:host.id,reserved:{...r},reason:'Verified host with sufficient capacity; best-fit placement'};
}
export function validateHostHeartbeat(host:CloudHost,now=Date.now()):boolean{
  if(!host.verifiedAt||!host.lastHeartbeatAt||host.status!=='ready')return false;
  const heartbeat=Date.parse(host.lastHeartbeatAt);
  return Number.isFinite(heartbeat)&&heartbeat<=now+30_000&&now-heartbeat<=90_000;
}
