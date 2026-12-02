import { MemoryRegistryStore } from './memory-store';
import { createDomain, Domain } from './core';

// .iz is IZAKHONO's private overlay namespace. .izt remains supported
// for compatibility with the earlier private-TLD test fixture.
export const PRIVATE_TLD = 'iz';
export const LEGACY_PRIVATE_TLDS = ['izt'] as const;
export const PRIVATE_TLDS = [PRIVATE_TLD, ...LEGACY_PRIVATE_TLDS] as const;

export function isPrivateTld(name: string) {
  const normalized = name.trim().toLowerCase().replace(/\.$/, '');
  return PRIVATE_TLDS.some((tld) => normalized.endsWith('.' + tld));
}

export async function provisionPrivateDomain(store: MemoryRegistryStore, input: Omit<Domain, 'status'|'createdAt'|'updatedAt'>) {
  if (!isPrivateTld(input.name)) throw new Error('private namespace must end in .iz or legacy .izt');
  return createDomain(store, input, 'izakhono-private-namespace');
}
