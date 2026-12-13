import { createSupabaseNodeStore } from './supabase-node-store.mjs';
import { createPersistentNodeControl } from './persistent-node-control.mjs';
import { createPersistentNodeJobs } from './persistent-node-jobs.mjs';

export function createNodeControlApi(options = {}) {
  const store = options.store || createSupabaseNodeStore(options);
  const control = options.control || createPersistentNodeControl({ store, controlToken: options.controlToken, nodeTokens: options.nodeTokens });
  const jobs = options.jobs || createPersistentNodeJobs({ store, controlToken: options.controlToken, nodeTokens: options.nodeTokens });
  return { store, control, jobs };
}
