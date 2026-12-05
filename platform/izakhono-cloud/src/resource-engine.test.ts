import assert from 'node:assert/strict';
import { InMemoryResourceLedger, ResourceEngineError, UniversalResourceEngine, planPlacements } from './resource-engine.js';
import type { CloudHost } from './host-registry.js';
async function main(): Promise<void> {
  const now = new Date().toISOString();
  const host = (id: string, failureDomain: string): CloudHost => ({
    id, identity: 'verified:' + id, region: 'af-south-1', zone: 'za-1', failureDomain,
    status: 'ready', verifiedAt: now, lastHeartbeatAt: now,
    capacity: { vcpu: 8, memoryMb: 16384, diskGb: 200 }, reserved: { vcpu: 0, memoryMb: 0, diskGb: 0 },
    capabilities: ['container', 'wasm']
  });
  const hosts = [host('h1', 'rack-a'), host('h2', 'rack-b')];
  const demand = (id: string) => ({ id, projectId: 'p1', kind: 'container' as const, resources: { vcpu: 4, memoryMb: 4096, diskGb: 40 }, placementGroup: 'web', spreadAcrossFailureDomains: true });
  const plan = planPlacements(hosts, [demand('a'), demand('b')]);
  assert.throws(() => planPlacements(hosts, [demand('duplicate'), demand('duplicate')]), (e: unknown) => e instanceof ResourceEngineError && e.code === 'invalid_demand');
  assert.equal(plan.placements.length, 2);
  assert.notEqual(plan.placements[0].failureDomain, plan.placements[1].failureDomain);
  const ledger = new InMemoryResourceLedger(hosts);
  let seq = 0;
  const engine = new UniversalResourceEngine(ledger, () => 'r' + (++seq), () => new Date());
  const [first, second] = await engine.reserve([demand('a'), demand('b')]);
  assert.equal(first.state, 'held'); assert.equal(second.state, 'held');
  await engine.transition(first.id, 'released');
  assert.equal((await engine.transition(first.id, 'released')).state, 'released');
  await engine.transition(second.id, 'committed');
  await assert.rejects(() => engine.transition(second.id, 'released'), (e: unknown) => e instanceof ResourceEngineError && e.code === 'invalid_transition');
  const onlyHost = host('only', 'rack-x');
  onlyHost.capacity = { vcpu: 4, memoryMb: 8192, diskGb: 80 };
  const oneLedger = new InMemoryResourceLedger([onlyHost]);
  const oneEngine = new UniversalResourceEngine(oneLedger, () => 'x');
  await assert.rejects(() => oneEngine.reserve([demand('x'), demand('y')]), (e: unknown) => e instanceof ResourceEngineError && e.code === 'no_capacity');
  console.log('IZAKHONO Universal Resource Engine tests passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
