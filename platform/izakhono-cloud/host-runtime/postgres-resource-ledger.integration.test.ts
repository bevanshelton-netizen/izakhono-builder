import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { Pool } from 'pg';
const require = createRequire(import.meta.url);
const { PostgresResourceLedger } = require('../src/postgres-resource-ledger.ts');
const { UniversalResourceEngine, ResourceEngineError } = require('../src/resource-engine.ts');
const { HostCapacityScheduler } = require('../src/host-scheduler.ts');

const connectionString = process.env.CLOUD_DATABASE_URL;
if (!connectionString) throw new Error('CLOUD_DATABASE_URL is required for PostgreSQL integration tests');
const pool = new Pool({ connectionString, max: 8 });

async function main(): Promise<void> {
  const suffix = randomUUID().replaceAll('-', '');
  const organizationId = 'org_izakhono';
  const projectId = 'integration_' + suffix;
  const hostId = 'integration_host_' + suffix;
  const now = new Date();
  const ledger = new PostgresResourceLedger(pool, organizationId);
  let reservationSequence = 0;
  const engine = new UniversalResourceEngine(ledger, () => 'integration_res_' + suffix + '_' + (++reservationSequence), () => new Date());

  try {
    await pool.query('INSERT INTO cloud_projects(id,organization_id,name,region) VALUES($1,$2,$3,$4)', [projectId, organizationId, 'Integration ' + suffix, 'za-jhb-1']);
    await pool.query(
      `INSERT INTO cloud_hosts(id,host_identity,organization_id,region,zone,failure_domain,status,verified_at,last_heartbeat_at,capacity_vcpu,capacity_memory_mb,capacity_disk_gb,capabilities)
       VALUES($1,$2,$3,'za-jhb-1','zone-a','rack-integration','ready',$4,$4,4,8192,100,'["container","kvm"]'::jsonb)`,
      [hostId, 'integration-identity-' + suffix, organizationId, now]
    );

    const makeWorkload = (id: string) => ({
      id, projectId, kind: 'container' as const,
      resources: { vcpu: 2, memoryMb: 2048, diskGb: 20 },
      requiredCapabilities: ['container'], region: 'za-jhb-1'
    });
    const concurrent = await Promise.all([
      engine.reserve([makeWorkload('parallel-a-' + suffix)]),
      engine.reserve([makeWorkload('parallel-b-' + suffix)])
    ]);
    assert.equal(concurrent.flat().length, 2, 'row-locked host capacity permits exactly two 2-vCPU reservations');
    await assert.rejects(
      () => engine.reserve([makeWorkload('parallel-c-' + suffix)]),
      (error: unknown) => error instanceof ResourceEngineError && (error as { code?: string }).code === 'no_capacity'
    );

    const active = concurrent.flat();
    await engine.transition(active[0].id, 'released');
    const afterRelease = await engine.reserve([makeWorkload('parallel-c-' + suffix)]);
    assert.equal(afterRelease.length, 1, 'released capacity becomes available to a later transaction');

    // Clear the remaining test reservations before checking cross-ledger capacity accounting.
    await engine.transition(active[1].id, 'released');
    await engine.transition(afterRelease[0].id, 'released');

    const foreignProject = 'foreign_' + suffix;
    await pool.query('INSERT INTO cloud_organizations(id,name) VALUES($1,$2)', [foreignProject, 'Foreign test org']);
    await pool.query('INSERT INTO cloud_projects(id,organization_id,name,region) VALUES($1,$2,$3,$4)', [foreignProject, foreignProject, 'Foreign project', 'za-jhb-1']);
    await assert.rejects(
      () => engine.reserve([{ ...makeWorkload('foreign-workload-' + suffix), projectId: foreignProject, resources: { vcpu: 1, memoryMb: 512, diskGb: 5 } }]),
      /outside the organization scope/
    );

    // Verify the legacy instance scheduler and universal ledger share one durable capacity pool.
    const instanceId = 'integration_vm_' + suffix;
    await pool.query(
      `INSERT INTO cloud_instances(id,organization_id,project_id,name,profile_id,vcpu,memory_mb,disk_gb,image,state,adapter)
       VALUES($1,$2,$3,$4,'small',3,3072,30,'test-image','requested','mock')`,
      [instanceId, organizationId, projectId, 'integration-vm-' + suffix]
    );
    const scheduler = new HostCapacityScheduler(pool);
    const scheduled = await scheduler.reserve({
      organizationId, instanceId, projectId,
      request: { projectId, region: 'za-jhb-1', requiredCapabilities: ['kvm'], resources: { vcpu: 3, memoryMb: 3072, diskGb: 30 } }
    });
    assert.equal(scheduled.hostId, hostId);
    await assert.rejects(
      () => engine.reserve([{ ...makeWorkload('cross-ledger-' + suffix), resources: { vcpu: 2, memoryMb: 1024, diskGb: 10 } }]),
      (error: unknown) => error instanceof ResourceEngineError && (error as { code?: string }).code === 'no_capacity'
    );
    assert.equal(await scheduler.release(instanceId), true);
    const crossLedgerAfterRelease = await engine.reserve([{ ...makeWorkload('cross-ledger-after-release-' + suffix), resources: { vcpu: 2, memoryMb: 1024, diskGb: 10 } }]);
    assert.equal(crossLedgerAfterRelease.length, 1);

    console.log('IZAKHONO CLOUD real PostgreSQL concurrency and shared-capacity integration tests passed');
  } finally {
    await pool.query('DELETE FROM cloud_resource_reservations WHERE organization_id=$1', [organizationId]);
    await pool.query('DELETE FROM cloud_capacity_reservations WHERE organization_id=$1', [organizationId]);
    await pool.query('DELETE FROM cloud_instances WHERE project_id=$1', [projectId]);
    await pool.query('DELETE FROM cloud_hosts WHERE id=$1', [hostId]);
    await pool.query('DELETE FROM cloud_projects WHERE id=$1', [projectId]);
    await pool.query('DELETE FROM cloud_projects WHERE id=$1', ['foreign_' + suffix]);
    await pool.query('DELETE FROM cloud_organizations WHERE id=$1', ['foreign_' + suffix]);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
