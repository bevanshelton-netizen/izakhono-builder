import { MemoryRegistryStore } from './memory-store';
import { isPrivateTld, provisionPrivateDomain } from './private-tld';

async function main(){
  const store = new MemoryRegistryStore();
  const expiresAt = new Date(Date.now()+86400000).toISOString();
  const yhvh = await provisionPrivateDomain(store, {
    name:'yhvhgospeltv.iz', registrarId:'izakhono-root', registrantId:'yhvh-gospel-tv', nameservers:[], expiresAt
  });
  if (yhvh.status !== 'pendingCreate') throw new Error('.iz private namespace provisioning failed');

  const legacy = await provisionPrivateDomain(store, {
    name:'calvin.izt', registrarId:'izakhono-test', registrantId:'legacy-test', nameservers:[], expiresAt
  });
  if (legacy.status !== 'pendingCreate') throw new Error('legacy .izt compatibility failed');
  if (!isPrivateTld('KORA.IZ') || !isPrivateTld('calvin.izt') || isPrivateTld('example.com')) {
    throw new Error('private TLD classification failed');
  }

  let rejected = false;
  try {
    await provisionPrivateDomain(store, {
      name:'not-private.example', registrarId:'izakhono-test', registrantId:'invalid-test', nameservers:[], expiresAt
    });
  } catch { rejected = true; }
  if (!rejected) throw new Error('non-private namespace was accepted');
  console.log('IZAKHONO .iz private namespace tests passed');
}

main().catch((error)=>{ console.error(error); throw error; });
