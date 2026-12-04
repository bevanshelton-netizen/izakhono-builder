import type { ComputeAdapter, InstanceProfile } from './control-plane';

/** Deterministic local-only adapter. It performs no network calls and creates no billable resources. */
export class MockComputeAdapter implements ComputeAdapter {
  readonly name = 'mock';
  readonly created: Array<{ id: string; name: string; profile: InstanceProfile; image: string; projectId: string }> = [];
  readonly deleted: string[] = [];
  failCreates = false;
  async create(input: { id: string; name: string; profile: InstanceProfile; image: string; projectId: string }) {
    if (this.failCreates) throw new Error('Mock adapter configured to fail');
    this.created.push({ ...input, profile: { ...input.profile } });
    return { state: 'running' as const };
  }
  async delete(instance: { id: string }) { this.deleted.push(instance.id); }
}