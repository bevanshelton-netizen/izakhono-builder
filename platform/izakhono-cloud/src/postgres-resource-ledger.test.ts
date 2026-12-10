import assert from 'node:assert/strict';
import { PostgresResourceLedger } from './postgres-resource-ledger.js';
import { ResourceEngineError, UniversalResourceEngine } from './resource-engine.js';
import type { CloudHost } from './host-registry.js';

async function main(): Promise<void> {
  const now = new Date().toISOString();
  const host: CloudHost = {
    id: 'host-pg-1', identity: 'verified-host-1', region: 'za-jhb-1', zone: 'za-1', failureDomain: 'rack-a',
    status: 'ready', verifiedAt: now, lastHeartbeatAt: now,
    capacity: { vcpu: 4, memoryMb: 8192, diskGb: 100 }, reserved: { vcpu: 0, memoryMb: 0, diskGb: 0 }, capabilities: ['container']
  };
  const reservations = new Map<string, any>();
  const instanceReservations = [{ host_id: host.id, vcpu: 1, memory_mb: 1024, disk_gb: 10 }];
  const calls: string[] = [];
  const client: any = {
    query: async (sql: string, values: any[] = []) => {
      calls.push(sql.trim().split(/\\s+/).slice(0, 4).join(' '));
      if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
      if (sql.includes('SELECT id FROM cloud_projects')) return { rows: values[1].filter((id: string) => id === 'project-1').map((id: string) => ({ id })), rowCount: values[1].filter((id: string) => id === 'project-1').length };
      if (sql.includes('SELECT * FROM cloud_hosts')) return { rows: [{
        id: host.id, host_identity: host.identity, region: host.region, zone: host.zone, failure_domain: host.failureDomain,
        status: host.status, verified_at: host.verifiedAt, last_heartbeat_at: host.lastHeartbeatAt,
        capacity_vcpu: host.capacity.vcpu, capacity_memory_mb: host.capacity.memoryMb, capacity_disk_gb: host.capacity.diskGb,
        capabilities: host.capabilities
      }], rowCount: 1 };
      if (sql.includes('SELECT * FROM cloud_resource_reservations')) return { rows: [...reservations.values()], rowCount: reservations.size };
      if (sql.includes('FROM cloud_capacity_reservations')) return { rows: instanceReservations, rowCount: instanceReservations.length };
      if (sql.startsWith('INSERT INTO cloud_resource_reservations')) {
        const [id, organization_id, project_id, workload_id, host_id, vcpu, memory_mb, disk_gb, state, created_at] = values;
        const row = { id, organization_id, project_id, workload_id, host_id, vcpu, memory_mb, disk_gb, state, created_at };
        reservations.set(id, row); return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('UPDATE cloud_resource_reservations')) {
        const [id, state] = values; const row = reservations.get(id);
        if (row) row.state = state;
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    release: () => {}
  };
  const pool: any = { connect: async () => client };
  let id = 0;
  const ledger = new PostgresResourceLedger(pool, 'org_izakhono');
  const engine = new UniversalResourceEngine(ledger, () => 'pg-res-' + (++id), () => new Date());
  const workload = { id: 'web-1', projectId: 'project-1', kind: 'container' as const, resources: { vcpu: 2, memoryMb: 2048, diskGb: 20 }, requiredCapabilities: ['container'] };
  const [first] = await engine.reserve([workload]);
  assert.equal(first.state, 'held');
  assert.equal(reservations.size, 1);
  const [repeat] = await engine.reserve([workload]);
  assert.equal(repeat.id, first.id, 'same project/workload returns its existing active reservation');
  assert.equal(reservations.size, 1);
  await assert.rejects(() => engine.reserve([{ ...workload, id: 'web-2' }]), (e: unknown) => e instanceof ResourceEngineError && e.code === 'no_capacity');
  await engine.transition(first.id, 'released');
  assert.equal(reservations.get(first.id).state, 'released');
  const [again] = await engine.reserve([workload]);
  assert.notEqual(again.id, first.id, 'released workload can be reserved again');
  assert.equal(reservations.size, 2);
  await assert.rejects(() => engine.reserve([{ ...workload, id: 'oversized', resources: { vcpu: 5, memoryMb: 2048, diskGb: 20 } }]), (e: unknown) => e instanceof ResourceEngineError && e.code === 'no_capacity');
  await assert.rejects(() => engine.reserve([{ ...workload, id: 'foreign-workload', projectId: 'project-foreign', resources: { vcpu: 1, memoryMb: 512, diskGb: 10 } }]), /outside the organization scope/);
  assert.ok(calls.filter(x => x === 'BEGIN').length >= 5);
  assert.ok(calls.includes('COMMIT'));
  console.log('IZAKHONO PostgreSQL resource ledger tests passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
