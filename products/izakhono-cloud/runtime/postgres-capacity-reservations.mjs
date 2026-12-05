import { randomUUID } from 'node:crypto';

async function tenantTransaction(pool, organizationId, work) {
  const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
  const release = typeof client.release === 'function' ? () => client.release() : () => {};
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [String(organizationId)]);
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    release();
  }
}

function validateRequest(spec, leaseSeconds) {
  if (!spec || !Number.isInteger(spec.vcpu) || spec.vcpu < 1 || !Number.isInteger(spec.memory_mib) || spec.memory_mib < 512 || !Number.isInteger(spec.disk_gib) || spec.disk_gib < 1) throw new Error('VALIDATED_CAPACITY_REQUEST_REQUIRED');
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 60 || leaseSeconds > 86400) throw new Error('INVALID_CAPACITY_LEASE_DURATION');
}

export function createPostgresCapacityReservationStore(pool, { maxInventoryAgeSeconds = 300, authorizedOwnerEntities = ['IZAKHONO Africa (Pty) Ltd'] } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error('POSTGRES_POOL_REQUIRED');
  if (!Number.isInteger(maxInventoryAgeSeconds) || maxInventoryAgeSeconds < 30 || maxInventoryAgeSeconds > 3600) throw new Error('INVALID_INVENTORY_FRESHNESS_LIMIT');
  if (!Array.isArray(authorizedOwnerEntities) || !authorizedOwnerEntities.length || authorizedOwnerEntities.some(entity => typeof entity !== 'string' || !entity.trim())) throw new Error('AUTHORIZED_OWNER_ENTITY_LIST_REQUIRED');

  return Object.freeze({
    persistence: 'postgresql',
    async reserve({ organizationId, jobId, capacityId, regionId, zoneId, spec, leaseSeconds = 900 }) {
      validateRequest(spec, leaseSeconds);
      if (!organizationId || !jobId || !capacityId || !regionId || !zoneId) throw new Error('CAPACITY_RESERVATION_SCOPE_REQUIRED');
      return tenantTransaction(pool, organizationId, async client => {
        const existing = await client.query(
          'SELECT * FROM cloud_capacity_reservations WHERE organization_id=$1 AND job_id=$2 FOR UPDATE',
          [String(organizationId), String(jobId)]
        );
        if (existing.rows.length) {
          const row = existing.rows[0];
          if (row.capacity_id !== String(capacityId) || Number(row.vcpu) !== spec.vcpu || Number(row.memory_mib) !== spec.memory_mib || Number(row.disk_gib) !== spec.disk_gib) throw new Error('CAPACITY_RESERVATION_REQUEST_CONFLICT');
          if (row.status !== 'held' && row.status !== 'committed') throw new Error('CAPACITY_RESERVATION_NOT_ACTIVE');
          return { reserved: true, reservation_id: row.id, status: row.status, replayed: true };
        }

        const inventory = await client.query(
          `SELECT id, provider, provider_node_ref, administrative_authority_verified, health_status,
                  verified_at, available_vcpu, available_memory_mib, available_storage_gib
           FROM cloud_capacity_inventory
           WHERE id=$1 AND region_id=$2 AND zone_id=$3
             AND owner_entity = ANY($4::text[])
             AND administrative_authority_verified=true
             AND health_status='healthy'
             AND verified_at >= now() - ($5::int * interval '1 second')
           FOR UPDATE`,
          [String(capacityId), String(regionId), String(zoneId), authorizedOwnerEntities, maxInventoryAgeSeconds]
        );
        const row = inventory.rows[0];
        if (!row) throw new Error('VERIFIED_OWNED_CAPACITY_REQUIRED');
        if (Number(row.available_vcpu) < spec.vcpu || Number(row.available_memory_mib) < spec.memory_mib || Number(row.available_storage_gib) < spec.disk_gib) throw new Error('CAPACITY_RESERVATION_DENIED');

        const updated = await client.query(
          `UPDATE cloud_capacity_inventory
           SET available_vcpu=available_vcpu-$2,
               available_memory_mib=available_memory_mib-$3,
               available_storage_gib=available_storage_gib-$4,
               updated_at=now()
           WHERE id=$1 AND available_vcpu >= $2 AND available_memory_mib >= $3 AND available_storage_gib >= $4
           RETURNING id`,
          [String(capacityId), spec.vcpu, spec.memory_mib, spec.disk_gib]
        );
        if (!updated.rows.length) throw new Error('CAPACITY_RESERVATION_RACE');
        const reservationId = `lease_${randomUUID().replaceAll('-', '')}`;
        await client.query(
          `INSERT INTO cloud_capacity_reservations
           (id, organization_id, job_id, capacity_id, vcpu, memory_mib, disk_gib, status, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'held',now()+($8::int * interval '1 second'))`,
          [reservationId, String(organizationId), String(jobId), String(capacityId), spec.vcpu, spec.memory_mib, spec.disk_gib, leaseSeconds]
        );
        return { reserved: true, reservation_id: reservationId, status: 'held', provider: row.provider, provider_node: row.provider_node_ref, replayed: false };
      });
    },

    async release({ organizationId, reservationId, reason = 'released' }) {
      if (!organizationId || !reservationId) throw new Error('CAPACITY_RESERVATION_SCOPE_REQUIRED');
      return tenantTransaction(pool, organizationId, async client => {
        const selected = await client.query('SELECT * FROM cloud_capacity_reservations WHERE organization_id=$1 AND id=$2 FOR UPDATE', [String(organizationId), String(reservationId)]);
        const row = selected.rows[0];
        if (!row) throw new Error('CAPACITY_RESERVATION_NOT_FOUND');
        if (row.status === 'released') return { released: true, replayed: true };
        if (row.status !== 'held') return { released: false, status: row.status };
        await client.query(
          `UPDATE cloud_capacity_inventory
           SET available_vcpu=available_vcpu+$2,
               available_memory_mib=available_memory_mib+$3,
               available_storage_gib=available_storage_gib+$4,
               updated_at=now()
           WHERE id=$1`,
          [row.capacity_id, Number(row.vcpu), Number(row.memory_mib), Number(row.disk_gib)]
        );
        await client.query(
          "UPDATE cloud_capacity_reservations SET status='released', updated_at=now() WHERE id=$1 AND organization_id=$2 AND status='held'",
          [String(reservationId), String(organizationId)]
        );
        return { released: true, replayed: false, reason: String(reason).slice(0, 120) };
      });
    },

    async commit({ organizationId, reservationId }) {
      if (!organizationId || !reservationId) throw new Error('CAPACITY_RESERVATION_SCOPE_REQUIRED');
      return tenantTransaction(pool, organizationId, async client => {
        const result = await client.query(
          "UPDATE cloud_capacity_reservations SET status='committed', updated_at=now() WHERE organization_id=$1 AND id=$2 AND status='held' RETURNING id",
          [String(organizationId), String(reservationId)]
        );
        if (result.rows.length) return { committed: true, replayed: false };
        const existing = await client.query('SELECT status FROM cloud_capacity_reservations WHERE organization_id=$1 AND id=$2', [String(organizationId), String(reservationId)]);
        if (existing.rows[0]?.status === 'committed') return { committed: true, replayed: true };
        throw new Error('CAPACITY_RESERVATION_NOT_HELD');
      });
    }
  });
}

/** Bind reservation-store operations to the orchestration worker contract. */
export function bindCapacityReservationCallbacks(reservationStore, { organizationId, capacityIdFor = capacity => capacity?.capacity_id, leaseSeconds = 900 } = {}) {
  if (!reservationStore || typeof reservationStore.reserve !== 'function' || typeof reservationStore.release !== 'function' || typeof reservationStore.commit !== 'function') throw new Error('CAPACITY_RESERVATION_STORE_REQUIRED');
  if (!organizationId) throw new Error('ORGANIZATION_ID_REQUIRED');
  return Object.freeze({
    reserveCapacity: async ({ job, intent, capacity }) => {
      const capacityId = capacityIdFor(capacity);
      if (!capacityId) throw new Error('CAPACITY_INVENTORY_ID_REQUIRED');
      return reservationStore.reserve({ organizationId, jobId: job.id, capacityId, regionId: capacity.region_id || intent.region, zoneId: capacity.zone_id || intent.zone, spec: intent.spec, leaseSeconds });
    },
    releaseCapacity: async ({ reservation_id, reason }) => reservationStore.release({ organizationId, reservationId: reservation_id, reason }),
    commitCapacity: async ({ reservation_id }) => reservationStore.commit({ organizationId, reservationId: reservation_id })
  });
}
