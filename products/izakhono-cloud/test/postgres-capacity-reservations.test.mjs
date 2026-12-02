import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresCapacityReservationStore, bindCapacityReservationCallbacks } from '../runtime/postgres-capacity-reservations.mjs';

function makePool({ reservation = null } = {}) {
  const calls = [];
  const client = {
    async query(sql, params=[]) {
      calls.push({ sql, params });
      if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) return { rows: [] };
      if (String(sql).includes("set_config('app.tenant_id'")) return { rows: [] };
      if (String(sql).includes('SELECT * FROM cloud_capacity_reservations')) return { rows: reservation ? [{ ...reservation }] : [] };
      if (String(sql).includes('SELECT id, provider, provider_node_ref')) return { rows: [{
        id: 'capacity-a', provider: 'proxmox-ve', provider_node_ref: 'owned-node-a',
        administrative_authority_verified: true, health_status: 'healthy',
        verified_at: '2026-12-02T00:00:00Z', available_vcpu: 8, available_memory_mib: 16384, available_storage_gib: 200
      }] };
      if (String(sql).includes('UPDATE cloud_capacity_inventory')) return { rows: [{ id: 'capacity-a' }] };
      if (String(sql).includes('INSERT INTO cloud_capacity_reservations')) return { rows: [] };
      if (String(sql).includes("UPDATE cloud_capacity_reservations SET status='committed'")) return { rows: [{ id: 'lease-a' }] };
      if (String(sql).includes("UPDATE cloud_capacity_reservations SET status='released'")) return { rows: [] };
      return { rows: [] };
    },
    release() { calls.push({ release: true }); }
  };
  return { calls, pool: { async connect() { return client; }, async query() { return { rows: [] }; } } };
}

test('capacity reservation locks verified inventory and atomically decrements resources', async () => {
  const fake = makePool();
  const store = createPostgresCapacityReservationStore(fake.pool);
  const result = await store.reserve({
    organizationId: 'org_test', jobId: 'job_test', capacityId: 'capacity-a', regionId: 'za-jhb-1', zoneId: 'za-jhb-1a',
    spec: { vcpu: 2, memory_mib: 4096, disk_gib: 40 }
  });
  assert.equal(result.reserved, true);
  assert.equal(result.status, 'held');
  const lock = fake.calls.find(call => String(call.sql).includes('FROM cloud_capacity_inventory'));
  assert.ok(lock.sql.includes('FOR UPDATE'));
  assert.ok(lock.sql.includes('owner_entity = ANY($4::text[])'));
  assert.deepEqual(lock.params.slice(1, 4), ['za-jhb-1', 'za-jhb-1a', ['IZAKHONO Africa (Pty) Ltd']]);
  const update = fake.calls.find(call => String(call.sql).includes('UPDATE cloud_capacity_inventory'));
  assert.deepEqual(update.params.slice(1), [2, 4096, 40]);
  assert.ok(fake.calls.some(call => String(call.sql).includes('INSERT INTO cloud_capacity_reservations')));
});

test('release restores held resources; committed leases are not returned to free pool', async () => {
  const fake = makePool({ reservation: { id: 'lease-a', capacity_id: 'capacity-a', vcpu: 2, memory_mib: 4096, disk_gib: 40, status: 'held' } });
  const store = createPostgresCapacityReservationStore(fake.pool);
  const result = await store.release({ organizationId: 'org_test', reservationId: 'lease-a', reason: 'provider verified cleanup' });
  assert.equal(result.released, true);
  assert.ok(fake.calls.some(call => String(call.sql).includes('available_vcpu=available_vcpu+$2')));
});

test('callback binding adapts durable reservation store to orchestration worker', async () => {
  const calls = [];
  const store = {
    async reserve(args) { calls.push(args); return { reserved: true, reservation_id: 'lease-callback' }; },
    async release(args) { calls.push(args); return { released: true }; },
    async commit(args) { calls.push(args); return { committed: true }; }
  };
  const callbacks = bindCapacityReservationCallbacks(store, { organizationId: 'org_test' });
  const reserved = await callbacks.reserveCapacity({ job: { id: 'job_test' }, intent: { spec: { vcpu: 1 } }, capacity: { capacity_id: 'capacity-a', region_id: 'za-jhb-1', zone_id: 'za-jhb-1a' } });
  assert.equal(reserved.reservation_id, 'lease-callback');
  await callbacks.releaseCapacity({ reservation_id: 'lease-callback', reason: 'test' });
  await callbacks.commitCapacity({ reservation_id: 'lease-callback' });
  assert.equal(calls.length, 3);
});
