import { createNodeStore, registerNode, heartbeatNode, authorizeWorkload, recordDeployment, drainNode, listReadyNodes } from './services/node-control.mjs';

const owner = { id:'owner-1', role:'owner', authenticated:true, verified:true };
const member = { id:'member-1', role:'member', authenticated:true, verified:true };
const store = createNodeStore();

let result = registerNode(store, { principal:owner, node:{ node_id:'node-a', environment:'production', capabilities:['container','http'], runtime_version:'node24', security_posture:'ready' } });
if (!result.ok || result.node.state !== 'registered') throw new Error('node registration failed');

result = heartbeatNode(store, { node_id:'node-a', health:'healthy', revision:'rev-1' });
if (!result.ok || result.node.state !== 'registered' || result.node.health !== 'unknown' || result.node.revision !== null) throw new Error('heartbeat accepted self-reported health or release identity');
if (listReadyNodes(store).length !== 0) throw new Error('heartbeat exposed an unattested node as ready');
// Simulate only a separately verified attestation store result; heartbeat itself does not set these flags.
store.set('node-a', { ...store.get('node-a'), state:'ready', health:'healthy', security_posture:'ready', revision:'rev-2', health_evidence_verified:true, security_evidence_verified:true });

result = authorizeWorkload(store, { principal:member, node_id:'node-a', revision:'rev-2' });
if (result.ok || result.reason !== 'fortress_deny') throw new Error('member bypassed node execution gate');

result = authorizeWorkload(store, { principal:owner, node_id:'node-a', revision:'rev-2' });
if (!result.ok || result.node.desired_workload.revision !== 'rev-2') throw new Error('owner workload authorization failed');

result = recordDeployment(store, { node_id:'node-a', revision:'rev-1' });
if (result.ok || result.reason !== 'revision_not_authorized') throw new Error('unauthorized revision deployed');

result = recordDeployment(store, { node_id:'node-a', revision:'rev-2' });
if (!result.ok || !result.deployment_verified) throw new Error('authorized deployment was not verified');

if (listReadyNodes(store).length !== 1) throw new Error('ready node inventory failed');

result = drainNode(store, { principal:owner, node_id:'node-a' });
if (!result.ok || result.node.state !== 'draining') throw new Error('node drain failed');
if (listReadyNodes(store).length !== 0) throw new Error('draining node remained deployable');

const unhealthyStore = createNodeStore([{ node_id:'node-b', state:'registered', health:'degraded', security_posture:'ready', health_evidence_verified:true, security_evidence_verified:true }]);
result = authorizeWorkload(unhealthyStore, { principal:owner, node_id:'node-b', revision:'rev-3' });
if (result.ok || result.reason !== 'independent_health_attestation_required') throw new Error('unhealthy node accepted workload');

const insecureStore = createNodeStore([{ node_id:'node-c', state:'registered', health:'healthy', security_posture:'unknown', health_evidence_verified:true, security_evidence_verified:false }]);
result = authorizeWorkload(insecureStore, { principal:owner, node_id:'node-c', revision:'rev-4' });
if (result.ok || result.reason !== 'independent_security_attestation_required') throw new Error('insecure node accepted workload');

console.log('IZAKHONO ONE node control test: PASS');

const unattestedStore = createNodeStore([{ node_id:'node-d', state:'ready', health:'healthy', security_posture:'ready' }]);
result = authorizeWorkload(unattestedStore, { principal:owner, node_id:'node-d', revision:'rev-5' });
if (result.ok || result.reason !== 'independent_health_attestation_required') throw new Error('unattested node accepted workload');
if (listReadyNodes(unattestedStore).length !== 0) throw new Error('unattested node appeared in ready inventory');
