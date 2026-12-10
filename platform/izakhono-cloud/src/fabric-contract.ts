/**
 * IZAKHONO FABRIC — software-defined execution contract.
 * This module describes the software boundary between the cloud control plane
 * and replaceable execution agents. It performs no network or host operations.
 */
export type WorkloadKind='virtual_machine'|'container'|'wasm';
export type ExecutionState='accepted'|'starting'|'running'|'stopping'|'stopped'|'failed';
export interface ResourceVector { vcpu:number; memoryMb:number; storageMb:number; }
export interface WorkloadSpec {
  workloadId:string; projectId:string; kind:WorkloadKind; imageDigest:string;
  resources:ResourceVector; command?:string[]; environment?:Record<string,string>;
  networkPolicyId:string; secretReferences:string[];
}
export interface AgentIdentity { hostId:string; keyId:string; certificateFingerprint:string; }
export interface AgentCapabilities {
  protocolVersion:string; workloadKinds:WorkloadKind[]; architectures:('x86_64'|'arm64')[];
  isolationModes:('kvm'|'namespaces'|'wasm-sandbox')[]; features:string[];
}
export interface ExecutionReceipt {
  receiptId:string; hostId:string; workloadId:string; state:ExecutionState;
  imageDigest:string; observedResources:ResourceVector; agentSequence:number;
  issuedAt:string; signature:string; keyId:string;
}
export interface AgentAttestation {
  identity:AgentIdentity; capabilities:AgentCapabilities; issuedAt:string;
  nonce:string; signature:string;
}
export interface AgentTransport {
  attest(hostId:string,nonce:string):Promise<AgentAttestation>;
  applyDesiredState(hostId:string,spec:WorkloadSpec):Promise<ExecutionReceipt>;
  inspect(hostId:string,workloadId:string):Promise<ExecutionReceipt>;
  stop(hostId:string,workloadId:string):Promise<ExecutionReceipt>;
}
export interface ReceiptVerifier {
  verifyAttestation(attestation:AgentAttestation,expectedHostId:string,nonce:string):Promise<boolean>;
  verifyReceipt(receipt:ExecutionReceipt,expectedHostId:string,expectedWorkloadId:string):Promise<boolean>;
}
export class FabricProtocolError extends Error {
  constructor(public readonly code:string,message:string){super(message);this.name='FabricProtocolError';}
}
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
const digest=(s:string)=>/^[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/.test(s);
export function validateWorkloadSpec(spec:WorkloadSpec):void {
  if(!spec.workloadId||!spec.projectId||!spec.networkPolicyId)throw new FabricProtocolError('invalid_identity','Workload, project and network policy identifiers are required');
  if(!digest(spec.imageDigest))throw new FabricProtocolError('invalid_image','Workload image must use an immutable SHA-256 digest');
  if(!positive(spec.resources.vcpu)||!positive(spec.resources.memoryMb)||!positive(spec.resources.storageMb))throw new FabricProtocolError('invalid_resources','All requested resource quantities must be positive safe integers');
  if(spec.kind==='wasm'&&spec.resources.vcpu>64)throw new FabricProtocolError('wasm_resource_limit','WASM workload exceeds the configured vCPU safety ceiling');
  if(spec.environment&&Object.keys(spec.environment).some(k=>/TOKEN|SECRET|PASSWORD|PRIVATE_KEY|API_KEY/i.test(k)))throw new FabricProtocolError('secret_in_environment','Secrets must be injected by reference, never as workload environment values');
  if(spec.secretReferences.some(x=>!/^secret:[a-zA-Z0-9/_-]{3,160}$/.test(x)))throw new FabricProtocolError('invalid_secret_reference','Secrets must use approved secret references');
}
export async function verifyAgentAttestation(transport:AgentTransport,verifier:ReceiptVerifier,hostId:string,nonce:string,required:Partial<AgentCapabilities>={}):Promise<AgentCapabilities>{
  if(!hostId||nonce.length<24)throw new FabricProtocolError('invalid_challenge','Host ID and a strong challenge nonce are required');
  const attestation=await transport.attest(hostId,nonce);
  const attestedAt=Date.parse(attestation.issuedAt);
  if(!Number.isFinite(attestedAt)||Math.abs(Date.now()-attestedAt)>60_000||!attestation.identity.keyId||!attestation.identity.certificateFingerprint)throw new FabricProtocolError('stale_attestation','Host attestation is stale or missing identity material');
  if(attestation.identity.hostId!==hostId||attestation.nonce!==nonce||!await verifier.verifyAttestation(attestation,hostId,nonce))throw new FabricProtocolError('attestation_failed','Host identity could not be cryptographically verified');
  const caps=attestation.capabilities;
  if(required.protocolVersion&&caps.protocolVersion!==required.protocolVersion)throw new FabricProtocolError('protocol_mismatch','Host agent protocol version is not approved');
  if(required.workloadKinds&&!required.workloadKinds.every(x=>caps.workloadKinds.includes(x)))throw new FabricProtocolError('capability_mismatch','Host agent lacks a required workload kind');
  if(required.isolationModes&&!required.isolationModes.every(x=>caps.isolationModes.includes(x)))throw new FabricProtocolError('isolation_mismatch','Host agent lacks a required isolation mode');
  return caps;
}
export async function applyVerifiedWorkload(transport:AgentTransport,verifier:ReceiptVerifier,hostId:string,spec:WorkloadSpec):Promise<ExecutionReceipt>{
  validateWorkloadSpec(spec);
  const receipt=await transport.applyDesiredState(hostId,spec);
  const receivedAt=Date.parse(receipt.issuedAt);
  if(!Number.isFinite(receivedAt)||Math.abs(Date.now()-receivedAt)>60_000||!Number.isSafeInteger(receipt.agentSequence)||receipt.agentSequence<1||!receipt.keyId)throw new FabricProtocolError('stale_receipt','Execution receipt is stale or incomplete');
  if(receipt.hostId!==hostId||receipt.workloadId!==spec.workloadId||receipt.imageDigest!==spec.imageDigest||!await verifier.verifyReceipt(receipt,hostId,spec.workloadId))
    throw new FabricProtocolError('receipt_unverified','Execution receipt failed identity, image or cryptographic verification');
  if(receipt.state!=='running')throw new FabricProtocolError('execution_not_running','Host did not confirm the requested workload is running');
  if(receipt.observedResources.vcpu<spec.resources.vcpu||receipt.observedResources.memoryMb<spec.resources.memoryMb||receipt.observedResources.storageMb<spec.resources.storageMb)
    throw new FabricProtocolError('resource_mismatch','Host reported fewer resources than requested');
  return receipt;
}
