import type {PgPool} from './postgres-repository.js';
import {chooseHost,type CloudHost,type PlacementRequest} from './host-registry.js';

const makeReservationId=()=>`res_${crypto.randomUUID().replaceAll('-','')}`;
export class HostCapacityScheduler {
  constructor(private readonly pool:PgPool){}
  async reserve(input:{organizationId:string;instanceId:string;projectId:string;request:PlacementRequest}):Promise<{reservationId:string;hostId:string}>{
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      const instance=await client.query<{id:string}>('SELECT id FROM cloud_instances WHERE id=$1 AND organization_id=$2 AND project_id=$3 FOR UPDATE',[input.instanceId,input.organizationId,input.projectId]);
      if(!instance.rows[0])throw new Error('Instance not found in organization and project scope');
      const existing=await client.query<{id:string;host_id:string}>('SELECT id,host_id FROM cloud_capacity_reservations WHERE instance_id=$1 AND status IN (\'reserved\',\'committed\')',[input.instanceId]);
      if(existing.rows[0]){await client.query('COMMIT');return{reservationId:existing.rows[0].id,hostId:existing.rows[0].host_id};}
      const locked=await client.query<any>("SELECT * FROM cloud_hosts WHERE organization_id=$1 AND status='ready' AND verified_at IS NOT NULL AND last_heartbeat_at>now()-interval '90 seconds' ORDER BY id FOR UPDATE",[input.organizationId]);
      const hosts:CloudHost[]=[];
      for(const row of locked.rows){
        const totals=await client.query<any>("SELECT COALESCE(SUM(vcpu),0)::int AS vcpu,COALESCE(SUM(memory_mb),0)::bigint AS memory_mb,COALESCE(SUM(disk_gb),0)::int AS disk_gb FROM (SELECT vcpu,memory_mb,disk_gb FROM cloud_capacity_reservations WHERE host_id=$1 AND status IN ('reserved','committed') UNION ALL SELECT vcpu,memory_mb,disk_gb FROM cloud_resource_reservations WHERE host_id=$1 AND state IN ('held','committed')) active_reservations",[row.id]);
        const reserved=totals.rows[0]||{};
        hosts.push({id:row.id,identity:row.host_identity,region:row.region,zone:row.zone,failureDomain:row.failure_domain,status:row.status,verifiedAt:row.verified_at?new Date(row.verified_at).toISOString():null,lastHeartbeatAt:row.last_heartbeat_at?new Date(row.last_heartbeat_at).toISOString():null,capacity:{vcpu:Number(row.capacity_vcpu),memoryMb:Number(row.capacity_memory_mb),diskGb:Number(row.capacity_disk_gb)},reserved:{vcpu:Number(reserved.vcpu||0),memoryMb:Number(reserved.memory_mb||0),diskGb:Number(reserved.disk_gb||0)},capabilities:Array.isArray(row.capabilities)?row.capabilities:JSON.parse(row.capabilities||'[]')});
      }
      const decision=chooseHost(hosts,input.request);const reservationId=makeReservationId();
      await client.query("INSERT INTO cloud_capacity_reservations(id,organization_id,host_id,project_id,instance_id,vcpu,memory_mb,disk_gb,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'reserved')",[reservationId,input.organizationId,decision.hostId,input.projectId,input.instanceId,decision.reserved.vcpu,decision.reserved.memoryMb,decision.reserved.diskGb]);
      await client.query('COMMIT');return{reservationId,hostId:decision.hostId};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async release(instanceId:string):Promise<boolean>{
    const client=await this.pool.connect();
    try{const result=await client.query("UPDATE cloud_capacity_reservations SET status='released',released_at=now() WHERE instance_id=$1 AND status IN ('reserved','committed') RETURNING id",[instanceId]);return result.rowCount===1;}finally{client.release();}
  }
}
