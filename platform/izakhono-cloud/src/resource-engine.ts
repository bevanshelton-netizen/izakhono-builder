import type { CloudHost, HostCapacity } from './host-registry.js';

export interface ResourceDemand { vcpu: number; memoryMb: number; diskGb: number; }
export interface DesiredWorkload {
  id: string;
  projectId: string;
  kind: 'virtual_machine' | 'container' | 'wasm';
  resources: ResourceDemand;
  requiredCapabilities?: string[];
  region?: string;
  placementGroup?: string;
  spreadAcrossFailureDomains?: boolean;
  antiAffinityHostIds?: string[];
}
export interface PlannedPlacement { workloadId: string; hostId: string; failureDomain: string; resources: ResourceDemand; }
export interface PlacementPlan { placements: PlannedPlacement[]; unplaced: string[]; }
export interface Reservation { id: string; workloadId: string; projectId: string; hostId: string; resources: ResourceDemand; state: 'held' | 'committed' | 'released'; createdAt: string; }
export interface ResourceLedger {
  transact<T>(work: (tx: ResourceLedgerTransaction) => T | Promise<T>): Promise<T>;
}
export interface ResourceLedgerTransaction {
  hosts(): CloudHost[];
  reservations(): Reservation[];
  putReservation(reservation: Reservation): void;
  updateHost(host: CloudHost): void;
}
export class ResourceEngineError extends Error {
  constructor(readonly code: 'invalid_demand' | 'no_capacity' | 'reservation_not_found' | 'invalid_transition', message: string) { super(message); this.name = 'ResourceEngineError'; }
}
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const cloneHost = (h: CloudHost): CloudHost => ({ ...h, capacity: { ...h.capacity }, reserved: { ...h.reserved }, capabilities: [...h.capabilities] });
const cloneReservation = (r: Reservation): Reservation => ({ ...r, resources: { ...r.resources } });

export class InMemoryResourceLedger implements ResourceLedger {
  private hostRows = new Map<string, CloudHost>();
  private reservationRows = new Map<string, Reservation>();
  private tail: Promise<void> = Promise.resolve();
  constructor(hosts: CloudHost[] = []) { for (const host of hosts) this.hostRows.set(host.id, cloneHost(host)); }
  async transact<T>(work: (tx: ResourceLedgerTransaction) => T | Promise<T>): Promise<T> {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const previous = this.tail; this.tail = previous.then(() => gate);
    await previous;
    const hosts = new Map([...this.hostRows].map(([id, host]) => [id, cloneHost(host)]));
    const reservations = new Map([...this.reservationRows].map(([id, row]) => [id, cloneReservation(row)]));
    const tx: ResourceLedgerTransaction = {
      hosts: () => [...hosts.values()].map(cloneHost),
      reservations: () => [...reservations.values()].map(cloneReservation),
      putReservation: row => { reservations.set(row.id, cloneReservation(row)); },
      updateHost: host => { hosts.set(host.id, cloneHost(host)); }
    };
    try {
      const result = await work(tx);
      this.hostRows = hosts; this.reservationRows = reservations;
      return result;
    } finally { release(); }
  }
}
function hostFits(host: CloudHost, demand: ResourceDemand, now: number, required: string[], region?: string): boolean {
  const heartbeat = host.lastHeartbeatAt ? Date.parse(host.lastHeartbeatAt) : NaN;
  return host.status === 'ready' && !!host.verifiedAt && Number.isFinite(heartbeat) &&
    heartbeat <= now + 30_000 && now - heartbeat <= 90_000 &&
    (!region || host.region === region) && required.every(c => host.capabilities.includes(c)) &&
    host.capacity.vcpu - host.reserved.vcpu >= demand.vcpu &&
    host.capacity.memoryMb - host.reserved.memoryMb >= demand.memoryMb &&
    host.capacity.diskGb - host.reserved.diskGb >= demand.diskGb;
}
function score(host: CloudHost, demand: ResourceDemand): number {
  return (host.capacity.vcpu - host.reserved.vcpu - demand.vcpu) / Math.max(1, host.capacity.vcpu) +
    (host.capacity.memoryMb - host.reserved.memoryMb - demand.memoryMb) / Math.max(1, host.capacity.memoryMb) +
    (host.capacity.diskGb - host.reserved.diskGb - demand.diskGb) / Math.max(1, host.capacity.diskGb);
}
export function planPlacements(hosts: CloudHost[], workloads: DesiredWorkload[], now = Date.now()): PlacementPlan {
  const workloadIds = new Set<string>();
  for (const workload of workloads) {
    if (!workload.id || workloadIds.has(workload.id)) throw new ResourceEngineError('invalid_demand', 'Every workload in a placement batch must have a unique non-empty ID');
    workloadIds.add(workload.id);
  }
  const remaining = hosts.map(cloneHost);
  const placements: PlannedPlacement[] = [];
  const unplaced: string[] = [];
  const ordered = [...workloads].sort((a, b) => {
    const size = (w: DesiredWorkload) => w.resources.vcpu + w.resources.memoryMb / 1024 + w.resources.diskGb / 10;
    return size(b) - size(a) || a.id.localeCompare(b.id);
  });
  for (const workload of ordered) {
    const d = workload.resources;
    if (!workload.id || !workload.projectId || !positive(d.vcpu) || !positive(d.memoryMb) || !positive(d.diskGb)) throw new ResourceEngineError('invalid_demand', 'Workload identity and positive integer resource demands are required');
    const eligible = remaining.filter(h => !workload.antiAffinityHostIds?.includes(h.id) && hostFits(h, d, now, workload.requiredCapabilities ?? [], workload.region));
    const usedDomains = new Set(placements.filter(p => workloads.find(w => w.id === p.workloadId)?.placementGroup === workload.placementGroup).map(p => p.failureDomain));
    eligible.sort((a, b) => {
      if (workload.spreadAcrossFailureDomains) {
        const aUsed = usedDomains.has(a.failureDomain) ? 1 : 0, bUsed = usedDomains.has(b.failureDomain) ? 1 : 0;
        if (aUsed !== bUsed) return aUsed - bUsed;
      }
      return score(a, d) - score(b, d) || a.id.localeCompare(b.id);
    });
    const host = eligible[0];
    if (!host) { unplaced.push(workload.id); continue; }
    host.reserved.vcpu += d.vcpu; host.reserved.memoryMb += d.memoryMb; host.reserved.diskGb += d.diskGb;
    placements.push({ workloadId: workload.id, hostId: host.id, failureDomain: host.failureDomain, resources: { ...d } });
  }
  return { placements, unplaced };
}
export class UniversalResourceEngine {
  constructor(private readonly ledger: ResourceLedger, private readonly id: () => string = () => crypto.randomUUID(), private readonly now: () => Date = () => new Date()) {}
  async reserve(workloads: DesiredWorkload[]): Promise<Reservation[]> {
    return this.ledger.transact(tx => {
      const seen = new Set<string>();
      const active = tx.reservations().filter(r => r.state !== 'released');
      const existing: Reservation[] = [];
      const pending: DesiredWorkload[] = [];
      for (const workload of workloads) {
        if (!workload.id || seen.has(workload.id)) throw new ResourceEngineError('invalid_demand', 'Every workload in a reservation batch must have a unique non-empty ID');
        seen.add(workload.id);
        const prior = active.find(r => r.projectId === workload.projectId && r.workloadId === workload.id);
        if (!prior) { pending.push(workload); continue; }
        if (prior.resources.vcpu !== workload.resources.vcpu || prior.resources.memoryMb !== workload.resources.memoryMb || prior.resources.diskGb !== workload.resources.diskGb) {
          throw new ResourceEngineError('invalid_demand', 'An active workload reservation already exists with different resource requirements');
        }
        existing.push(prior);
      }
      const plan = planPlacements(tx.hosts(), pending, this.now().getTime());
      if (plan.unplaced.length) throw new ResourceEngineError('no_capacity', 'Atomic reservation rejected; no capacity for: ' + plan.unplaced.join(', '));
      const hosts = new Map(tx.hosts().map(h => [h.id, h]));
      const rows = plan.placements.map(p => {
        const host = hosts.get(p.hostId)!;
        host.reserved.vcpu += p.resources.vcpu; host.reserved.memoryMb += p.resources.memoryMb; host.reserved.diskGb += p.resources.diskGb;
        tx.updateHost(host);
        const workload = pending.find(w => w.id === p.workloadId)!;
        const row: Reservation = { id: this.id(), workloadId: p.workloadId, projectId: workload.projectId, hostId: p.hostId, resources: { ...p.resources }, state: 'held', createdAt: this.now().toISOString() };
        tx.putReservation(row); return row;
      });
      return [...existing, ...rows];
    });
  }
  async transition(reservationId: string, target: 'committed' | 'released'): Promise<Reservation> {
    return this.ledger.transact(tx => {
      const row = tx.reservations().find(r => r.id === reservationId);
      if (!row) throw new ResourceEngineError('reservation_not_found', 'Reservation does not exist');
      if (row.state === target) return row;
      if (row.state !== 'held') throw new ResourceEngineError('invalid_transition', 'Only held reservations may be committed or released');
      if (target === 'released') {
        const host = tx.hosts().find(h => h.id === row.hostId);
        if (!host) throw new ResourceEngineError('reservation_not_found', 'Reserved host no longer exists');
        host.reserved.vcpu = Math.max(0, host.reserved.vcpu - row.resources.vcpu);
        host.reserved.memoryMb = Math.max(0, host.reserved.memoryMb - row.resources.memoryMb);
        host.reserved.diskGb = Math.max(0, host.reserved.diskGb - row.resources.diskGb);
        tx.updateHost(host);
      }
      row.state = target; tx.putReservation(row); return row;
    });
  }
}
