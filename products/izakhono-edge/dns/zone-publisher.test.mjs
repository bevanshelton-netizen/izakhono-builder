import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { signZoneBundle } from './zone-contract.mjs';
import { publishSignedZone } from './zone-publisher.mjs';

const base={schemaVersion:1,tenantId:'tenant_edge01',revision:1,createdAt:'2026-12-30T12:00:00.000Z',ownershipVerifiedAt:'2026-12-30T12:01:00.000Z',ownershipProofId:'proof_ci001',zone:'example.org',serial:2026123001,ttl:300,nameservers:['ns1.dns.example.org','ns2.dns.example.org'],records:[{type:'A',name:'@',value:'1.1.1.1',ttl:300}]};
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-dns-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return {dir,...generateKeyPairSync('ed25519')};}

test('publishes signed DNS revision as a versioned candidate without claiming activation',async t=>{
 const {dir,privateKey,publicKey}=await fixture(t); const envelope=signZoneBundle(base,privateKey);
 const result=await publishSignedZone({zone:base,envelope,publicKey,outputDir:dir});
 assert.equal(result.rendered,true); assert.equal(result.activated,false);
 assert.match(await fs.readFile(result.zoneFile,'utf8'),/example\.org/);
 const current=JSON.parse(await fs.readFile(path.join(dir,'example.org','current.json'),'utf8'));
 assert.equal(current.revision,1);
});
test('rejects tampered signatures and non-monotonic revisions',async t=>{
 const {dir,privateKey,publicKey}=await fixture(t); const envelope=signZoneBundle(base,privateKey);
 const altered={...base,records:[{type:'A',name:'@',value:'8.8.8.8',ttl:300}]};
 assert.equal((await publishSignedZone({zone:altered,envelope,publicKey,outputDir:dir})).reason,'invalid_signature');
 await publishSignedZone({zone:base,envelope,publicKey,outputDir:dir});
 assert.equal((await publishSignedZone({zone:base,envelope,publicKey,outputDir:dir})).reason,'revision_not_newer');
 const staleSerial={...base,revision:2}; const staleEnvelope=signZoneBundle(staleSerial,privateKey);
 assert.equal((await publishSignedZone({zone:staleSerial,envelope:staleEnvelope,publicKey,outputDir:dir})).reason,'serial_not_newer');
});
