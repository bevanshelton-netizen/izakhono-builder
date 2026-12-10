import assert from 'node:assert/strict';
import { applyVerifiedWorkload, verifyAgentAttestation, FabricProtocolError, type AgentTransport, type ReceiptVerifier, type WorkloadSpec } from './fabric-contract.js';

const spec: WorkloadSpec = {
  workloadId: 'wl_1', projectId: 'prj_1', kind: 'container',
  imageDigest: 'registry/app@sha256:' + 'a'.repeat(64),
  resources: { vcpu: 2, memoryMb: 1024, storageMb: 2048 },
  networkPolicyId: 'netpol_1', secretReferences: ['secret:prod/db/password']
};
let tamper = false;
const transport: AgentTransport = {
  attest: async (hostId, nonce) => ({
    identity: { hostId, keyId: 'key-1', certificateFingerprint: 'sha256:abc' },
    capabilities: { protocolVersion: '1', workloadKinds: ['container', 'wasm'], architectures: ['x86_64'], isolationModes: ['namespaces', 'wasm-sandbox'], features: [] },
    issuedAt: new Date().toISOString(), nonce, signature: 'signed'
  }),
  applyDesiredState: async (hostId, input) => ({
    receiptId: 'rcpt_1', hostId: tamper ? 'host-other' : hostId,
    workloadId: input.workloadId, state: 'running', imageDigest: input.imageDigest,
    observedResources: input.resources, agentSequence: 1, issuedAt: new Date().toISOString(),
    signature: 'signed', keyId: 'key-1'
  }),
  inspect: async () => { throw new Error('unused'); },
  stop: async () => { throw new Error('unused'); }
};
const verifier: ReceiptVerifier = { verifyAttestation: async () => true, verifyReceipt: async () => true };

function expectReject(promise: Promise<unknown>, code: string): Promise<void> {
  return assert.rejects(promise, (error: unknown) => error instanceof FabricProtocolError && error.code === code);
}
async function run(): Promise<void> {
  const caps = await verifyAgentAttestation(transport, verifier, 'host-1', 'n'.repeat(32), { protocolVersion: '1', workloadKinds: ['container'] });
  assert.ok(caps.workloadKinds.includes('container'));
  const receipt = await applyVerifiedWorkload(transport, verifier, 'host-1', spec);
  assert.equal(receipt.state, 'running');
  await expectReject(applyVerifiedWorkload(transport, verifier, 'host-1', { ...spec, environment: { DATABASE_PASSWORD: 'plaintext' } }), 'secret_in_environment');
  tamper = true;
  await expectReject(applyVerifiedWorkload(transport, verifier, 'host-1', spec), 'receipt_unverified');
  console.log('IZAKHONO FABRIC contract tests passed');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
