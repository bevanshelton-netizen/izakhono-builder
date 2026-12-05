import type { CloudHost } from './host-registry.js';
import type { PgPool } from './postgres-repository.js';
import type { Reservation, ResourceLedger, ResourceLedgerTransaction } from './resource-engine.js';

/** PostgreSQL ledger. Host rows are locked in stable order so concurrent reservations cannot overbook the same pool. */
export class PostgresResourceLedger implements ResourceLedger {
  constructor(private readonly pool: PgPool, private readonly organizationId: string) {
    if (!organizationId.trim()) throw new Error('Organization scope is required');
  }
  async transact<T>(work: (tx: ResourceLedgerTransaction) => T | Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const hostRows = await client.query<any>(
        'SELECT * FROM cloud_hosts WHERE organization_id=$1 ORDER BY id FOR UPDATE',
        [this.organizationId]
      );
      const reservationRows = await client.query<any>(
        'SELECT * FROM cloud_resource_reservations WHERE organization_id=$1 ORDER BY id FOR UPDATE',
        [this.organizationId]
      );
      const instanceReservationRows = await client.query<any>(
        "SELECT host_id,vcpu,memory_mb,disk_gb FROM cloud_capacity_reservations WHERE organization_id=$1 AND status IN ('reserved','committed') ORDER BY id FOR UPDATE",
        [this.organizationId]
      );
      const reservations = new Map<string, Reservation>();
      for (const row of reservationRows.rows) {
        reservations.set(row.id, {
          id: row.id, workloadId: row.workload_id, projectId: row.project_id, hostId: row.host_id,
          resources: { vcpu: Number(row.vcpu), memoryMb: Number(row.memory_mb), diskGb: Number(row.disk_gb) },
          state: row.state, createdAt: new Date(row.created_at).toISOString()
        });
      }
      const hosts: CloudHost[] = hostRows.rows.map((row: any) => {
        const reserved = [...reservations.values()].filter(r => r.hostId === row.id && r.state !== 'released');
        const instanceReserved = instanceReservationRows.rows.filter((r: any) => r.host_id === row.id);
        return {
          id: row.id, identity: row.host_identity, region: row.region, zone: row.zone, failureDomain: row.failure_domain,
          status: row.status, verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
          lastHeartbeatAt: row.last_heartbeat_at ? new Date(row.last_heartbeat_at).toISOString() : null,
          capacity: { vcpu: Number(row.capacity_vcpu), memoryMb: Number(row.capacity_memory_mb), diskGb: Number(row.capacity_disk_gb) },
          reserved: {
            vcpu: reserved.reduce((n, r) => n + r.resources.vcpu, 0) + instanceReserved.reduce((n: number, r: any) => n + Number(r.vcpu), 0),
            memoryMb: reserved.reduce((n, r) => n + r.resources.memoryMb, 0) + instanceReserved.reduce((n: number, r: any) => n + Number(r.memory_mb), 0),
            diskGb: reserved.reduce((n, r) => n + r.resources.diskGb, 0) + instanceReserved.reduce((n: number, r: any) => n + Number(r.disk_gb), 0)
          },
          capabilities: Array.isArray(row.capabilities) ? row.capabilities : JSON.parse(row.capabilities || '[]')
        };
      });
      const original = new Map([...reservations].map(([id, row]) => [id, { ...row, resources: { ...row.resources } }]));
      const hostMap = new Map(hosts.map(host => [host.id, host]));
      const tx: ResourceLedgerTransaction = {
        hosts: () => [...hostMap.values()].map(h => ({ ...h, capacity: { ...h.capacity }, reserved: { ...h.reserved }, capabilities: [...h.capabilities] })),
        reservations: () => [...reservations.values()].map(r => ({ ...r, resources: { ...r.resources } })),
        putReservation: row => { reservations.set(row.id, { ...row, resources: { ...row.resources } }); },
        updateHost: host => { hostMap.set(host.id, { ...host, capacity: { ...host.capacity }, reserved: { ...host.reserved }, capabilities: [...host.capabilities] }); }
      };
      const result = await work(tx);
      const newRows = [...reservations].filter(([id]) => !original.has(id)).map(([, row]) => row);
      const projectIds = [...new Set(newRows.map(row => row.projectId))];
      if (projectIds.length) {
        const ownedProjects = await client.query<{ id: string }>(
          'SELECT id FROM cloud_projects WHERE organization_id=$1 AND id=ANY($2::text[])',
          [this.organizationId, projectIds]
        );
        if (ownedProjects.rows.length !== projectIds.length) throw new Error('Resource reservation project is outside the organization scope');
      }
      for (const [id, row] of reservations) {
        const prior = original.get(id);
        if (!prior) {
          await client.query(
            'INSERT INTO cloud_resource_reservations(id,organization_id,project_id,workload_id,host_id,vcpu,memory_mb,disk_gb,state,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
            [row.id, this.organizationId, row.projectId, row.workloadId, row.hostId, row.resources.vcpu, row.resources.memoryMb, row.resources.diskGb, row.state, row.createdAt]
          );
        } else if (prior.state !== row.state) {
          await client.query(
            'UPDATE cloud_resource_reservations SET state=$2,updated_at=now() WHERE id=$1 AND organization_id=$3',
            [id, row.state, this.organizationId]
          );
        }
      }
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
