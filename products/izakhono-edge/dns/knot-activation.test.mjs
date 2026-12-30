import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { signZoneBundle } from './zone-contract.mjs';
import { activateSignedZone } from './knot-activation.mjs';

const zone={schemaVersion:1,tenantId:'tenant_edge01',revision:1,createdAt:'2026-12-30T12:00:00.000Z',ownershipVerifiedAt:'2026-12-30T12:01:00.000Z',ownershipProofId:'proof_ci001',zone:'example.org',serial:2026123001,ttl:300,nameservers:['ns1.dns.example.org','ns2.dns.example.org'],records:[{type:'A',name:'@',value:'1.1.1.1',ttl:300}]};
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-knot-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const keys=generateKeyPairSync('ed25519');return {...keys,zoneFile:path.join(dir,'zones','example.org.zone')};}

test('activates a signed zone only after Knot check, reload and authoritative serial verification',async t=>{
 const {privateKey,publicKey,zoneFile}=await fixture(t); const envelope=signZoneBundle(zone,privateKey); const calls=[],transactions=[]; let reads=0;
 const result=await activateSignedZone({zone,envelope,publicKey,zoneFile,runCommand:async(cmd,args)=>{calls.push([cmd,...args]);if(args[0]==='conf-read')return {stdout:++reads===1?'':zoneFile};},runTransaction:async(cmd,commands)=>transactions.push(commands),resolveSoa:async()=>({authoritative:true,serial:zone.serial,primary:'ns1.dns.example.org'})});
 assert.equal(result.activated,true); assert.equal(result.externalSecondaryVerified,false);
 assert.deepEqual(calls,[['knotc','conf-read','zone[example.org].file'],['knotc','conf-read','zone[example.org].file'],['knotc','-b','zone-check','example.org'],['knotc','-b','zone-reload','example.org']]);
 assert.deepEqual(transactions,[['conf-begin','conf-set zone[example.org]','conf-set zone[example.org].file '+zoneFile,'conf-commit']]);
 assert.equal(result.zoneConfigured,true);
 assert.match(await fs.readFile(zoneFile,'utf8'),/1\.1\.1\.1/);
});
test('rolls back the previous zone file when Knot validation fails',async t=>{
 const {privateKey,publicKey,zoneFile}=await fixture(t); await fs.mkdir(path.dirname(zoneFile),{recursive:true}); await fs.writeFile(zoneFile,'previous-zone');
 const envelope=signZoneBundle(zone,privateKey);
 let lookups=0; const result=await activateSignedZone({zone,envelope,publicKey,zoneFile,runCommand:async(cmd,args)=>{if(args[0]==='conf-read')return {stdout:zoneFile};if(args[0]==='zone-check')throw new Error('syntax error');},runTransaction:async()=>{},resolveSoa:async()=>({authoritative:true,serial:++lookups===1?zone.serial-1:zone.serial})});
 assert.equal(result.activated,false); assert.equal(result.rolledBack,true);
 assert.equal(await fs.readFile(zoneFile,'utf8'),'previous-zone');
});
test('rolls back when local authoritative SOA does not match the signed serial',async t=>{
 const {privateKey,publicKey,zoneFile}=await fixture(t); await fs.mkdir(path.dirname(zoneFile),{recursive:true}); await fs.writeFile(zoneFile,'previous-zone');
 const envelope=signZoneBundle(zone,privateKey);
 let lookups=0; const result=await activateSignedZone({zone,envelope,publicKey,zoneFile,runCommand:async(cmd,args)=>args[0]==='conf-read'?{stdout:zoneFile}:undefined,runTransaction:async()=>{},resolveSoa:async()=>({authoritative:true,serial:zone.serial-1})});
 assert.equal(result.reason,'local_authoritative_answer_mismatch');
 assert.equal(await fs.readFile(zoneFile,'utf8'),'previous-zone');
});
test('refuses an invalid signature before touching the zone file',async t=>{
 const {privateKey,publicKey,zoneFile}=await fixture(t); const envelope=signZoneBundle(zone,privateKey);
 const result=await activateSignedZone({zone:{...zone,serial:zone.serial+1},envelope,publicKey,zoneFile,runCommand:async()=>{},runTransaction:async()=>{},resolveSoa:async()=>({authoritative:true,serial:zone.serial})});
 assert.equal(result.reason,'invalid_signature');
 await assert.rejects(fs.readFile(zoneFile,'utf8'),{code:'ENOENT'});
});

test('refuses non-monotonic SOA serial before modifying an active zone',async t=>{
 const {privateKey,publicKey,zoneFile}=await fixture(t); await fs.mkdir(path.dirname(zoneFile),{recursive:true}); await fs.writeFile(zoneFile,'previous-zone');
 const envelope=signZoneBundle(zone,privateKey);
 const result=await activateSignedZone({zone,envelope,publicKey,zoneFile,runCommand:async()=>{},resolveSoa:async()=>({authoritative:true,serial:zone.serial})});
 assert.equal(result.reason,'serial_not_newer');
 assert.equal(await fs.readFile(zoneFile,'utf8'),'previous-zone');
});

test('configures a TSIG-authenticated independent secondary and verifies its SOA serial',async t=>{
 const {privateKey,publicKey,zoneFile}=await fixture(t); const envelope=signZoneBundle(zone,privateKey);
 const config=new Map();const transactions=[];const calls=[];
 const runCommand=async(cmd,args)=>{
  calls.push(args);
  if(args[0]==='conf-read')return {stdout:config.get(args[1])||''};
  return {stdout:''};
 };
 const runTransaction=async(cmd,commands)=>{
  transactions.push(commands);
  for(const line of commands){
   const m=line.match(/^conf-set\\s+(\\S+)\\s+(.+)$/);
   if(m)config.set(m[1],m[2]);
   const section=line.match(/^conf-set\\s+(key\\[[^\\]]+\\]|remote\\[[^\\]]+\\]|zone\\[[^\\]]+\\])$/);
   if(section)config.set(section[1],'');
  }
 };
 const transfer={secondaryIp:'8.8.4.4',keyName:'izakhono-xfr',secret:'A'.repeat(44)};
 const result=await activateSignedZone({
  zone,envelope,publicKey,zoneFile,transfer,runCommand,runTransaction,
  resolveSoa:async(name,server)=>({authoritative:true,serial:zone.serial,primary:server?'ns1.example.org':undefined})
 });
 assert.equal(result.activated,true);
 assert.equal(result.secondaryConfigured,true);
 assert.equal(result.externalSecondaryVerified,true);
 assert.equal(result.secondaryAddress,'8.8.4.4');
 assert.ok(transactions.some(commands=>commands.includes('conf-set remote[ns2].key izakhono-xfr')));
 assert.ok(transactions.some(commands=>commands.includes('conf-set zone[example.org].notify ns2')));
});
