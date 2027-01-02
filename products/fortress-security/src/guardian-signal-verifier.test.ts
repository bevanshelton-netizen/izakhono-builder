import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createEd25519GuardianSignalVerifier, guardianSignalSigningPayload } from "./guardian-signal-verifier.js";
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const signal={id:"guardian-event-1",summary:"EDGE exposure changed",affectedLayerIds:[1,4],digest:"a".repeat(64),now:"2026-12-28T12:00:00.000Z",keyId:"guardian-key-1",signature:""};
const tenantId="tenant-a",cycleId="cycle-a";
signal.signature=sign(null,Buffer.from(guardianSignalSigningPayload({tenantId,cycleId,signal})),privateKey).toString("base64url");
const verifier=createEd25519GuardianSignalVerifier({getActivePublicKey:async(tenant,key)=>{
 if(tenant!=="tenant-a"||key!=="guardian-key-1")throw new Error("key not authorized");
 return publicKey;
}});
assert.equal(await verifier({tenantId,cycleId,signal}),true);
assert.equal(await verifier({tenantId:"tenant-b",cycleId,signal}),false);
assert.equal(await verifier({tenantId,cycleId,signal:{...signal,summary:"tampered"}}),false);
assert.equal(await verifier({tenantId,cycleId,signal:{...signal,signature:"invalid"}}),false);
console.log("FORTRESS Ed25519 GUARDIAN signal verification tests passed.");
