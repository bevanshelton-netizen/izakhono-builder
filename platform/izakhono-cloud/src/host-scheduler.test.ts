import assert from 'node:assert/strict';
import { HostCapacityScheduler } from './host-scheduler.js';

async function main(): Promise<void> {
  const host={id:'host-1',host_identity:'physical-host-key-1',region:'za-jhb-1',zone:'zone-a',failure_domain:'rack-a',status:'ready',verified_at:new Date(),last_heartbeat_at:new Date(),capacity_vcpu:8,capacity_memory_mb:32768,capacity_disk_gb:500,capabilities:['kvm']};
  const calls:string[]=[];let reservation:any=null;
  const client:any={query:async(sql:string,values:any[]=[]):Promise<any>=>{calls.push(sql.trim().split(/\\s+/).slice(0,4).join(' '));
    if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK')return{rows:[],rowCount:0};
    if(sql.includes('SELECT id FROM cloud_instances'))return{rows:[{id:'vm_1'}],rowCount:1};
    if(sql.includes('SELECT id,host_id FROM cloud_capacity_reservations'))return{rows:reservation?[reservation]:[],rowCount:reservation?1:0};
    if(sql.includes('SELECT * FROM cloud_hosts'))return{rows:[host],rowCount:1};
    if(sql.includes('SELECT COALESCE(SUM(vcpu)'))return{rows:[{vcpu:reservation?2:0,memory_mb:reservation?4096:0,disk_gb:reservation?60:0}],rowCount:1};
    if(sql.includes('INSERT INTO cloud_capacity_reservations')){reservation={id:values[0],host_id:values[2]};return{rows:[],rowCount:1};}
    if(sql.includes("UPDATE cloud_capacity_reservations SET status='released'")){const existed=!!reservation;reservation=null;return{rows:existed?[{id:'res_1'}]:[],rowCount:existed?1:0};}
    throw new Error('Unexpected SQL: '+sql);
  },release:()=>{}};
  const pool:any={connect:async()=>client};const scheduler=new HostCapacityScheduler(pool);
  const input={organizationId:'org_izakhono',instanceId:'vm_1',projectId:'prj_1',request:{projectId:'prj_1',resources:{vcpu:2,memoryMb:4096,diskGb:60},requiredCapabilities:['kvm']}};
  const first=await scheduler.reserve(input);assert.equal(first.hostId,'host-1');assert.ok(first.reservationId);
  const second=await scheduler.reserve(input);assert.deepEqual(second,first,'repeated reservation returns the existing active reservation');
  assert.equal(await scheduler.release('vm_1'),true);
  assert.equal(await scheduler.release('vm_1'),false);
  assert.ok(calls.includes('BEGIN'));assert.ok(calls.includes('COMMIT'));
  console.log('IZAKHONO CLOUD transactional host scheduler tests passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
