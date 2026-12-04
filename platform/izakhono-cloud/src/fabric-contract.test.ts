import assert from 'node:assert/strict';
import {applyVerifiedWorkload,verifyAgentAttestation,FabricProtocolError,type AgentTransport,type ReceiptVerifier,type WorkloadSpec} from './fabric-contract.js';
async function main(){
const spec:WorkloadSpec={workloadId:'wl_1',projectId:'prj_1',kind:'container',imageDigest:'registry/app@sha256:'+'a'.repeat(64),resources:{vcpu:2,memoryMb:1024,storageMb:2048},networkPolicyId:'netpol_1',secretReferences:['secret:prod/db/password']};
let tamper=false;
const transport:AgentTransport={
 attest:async(hostId,nonce)=>({identity:{hostId,keyId:'key-1',certificateFingerprint:'sha256:abc'},capabilities:{protocolVersion:'1',workloadKinds:['container','wasm'],architectures:['x86_64'],isolationModes:['namespaces','wasm-sandbox'],features:[]},issuedAt:new Date().toISOString(),nonce,signature:'signed'}),
 applyDesiredState:async(hostId,input)=>({receiptId:'rcpt_1',hostId:tamper?'host-other':hostId,workloadId:input.workloadId,state:'running',imageDigest:input.imageDigest,observedResources:input.resources,agentSequence:1,issuedAt:new Date().toISOString(),signature:'signed',keyId:'key-1'}),
 inspect:async()=>{throw new Error('unused');},stop:async()=>{throw new Error('unused');}
};
const verifier:ReceiptVerifier={verifyAttestation:async()=>true,verifyReceipt:async()=>true};
const caps=await verifyAgentAttestation(transport,verifier,'host-1','n'.repeat(32),{protocolVersion:'1',workloadKinds:['container']});
assert.ok(caps.workloadKinds.includes('container'));
const receipt=await applyVerifiedWorkload(transport,verifier,'host-1',spec);assert.equal(receipt.state,'running');
await assert.rejects(()=>applyVerifiedWorkload(transport,verifier,'host-1',{...spec,environment:{DATABASE_PASSWORD:'plaintext'}}),(e:any)=>e instanceof FabricProtocolError&&e.code==='secret_in_environment');
tamper=true;
await assert.rejects(()=>applyVerifiedWorkload(transport,verifier,'host-1',spec),(e:any)=>e instanceof FabricProtocolError&&e.code==='receipt_unverified');
console.log('IZAKHONO FABRIC contract tests passed');

}
main().catch(error=>{console.error(error);process.exitCode=1;});
