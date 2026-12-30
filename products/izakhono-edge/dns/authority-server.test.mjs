import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { createAuthorityServer, parseKdigSoa } from './authority-server.mjs';

async function withServer(t,options){
  const server=createAuthorityServer(options);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return 'http://127.0.0.1:'+server.address().port;
}
test('parses Knot kdig SOA and requires the authoritative-answer flag',()=>{
  const output=';; ->>HEADER<<- opcode: QUERY; status: NOERROR; id: 7\n;; flags: qr aa; QUERY: 1, ANSWER: 1\nexample.org. 300 IN SOA ns1.example.org. hostmaster.example.org. 2026123001 3600 600 1209600 300\n';
  assert.deepEqual(parseKdigSoa(output),{authoritative:true,serial:2026123001});
  assert.deepEqual(parseKdigSoa(output.replace('qr aa','qr')),{authoritative:false,serial:2026123001});
});
test('requires bearer authentication before processing a signed zone activation',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-authority-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {publicKey}=generateKeyPairSync('ed25519');const key=publicKey.export({type:'spki',format:'pem'}).toString('base64');
  let called=false;
  const url=await withServer(t,{env:{EDGE_DNS_ADMIN_TOKEN:'a'.repeat(48),EDGE_DNS_PUBLIC_KEY_B64:key,EDGE_DNS_ZONE_DIR:dir},activate:async()=>{called=true;return {activated:true};}});
  const response=await fetch(url+'/v1/zones/activate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({zone:{zone:'example.org'},envelope:{}})});
  assert.equal(response.status,401);assert.equal(called,false);
});
test('activates only authenticated signed zone payloads and writes an audit event',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-authority-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {publicKey}=generateKeyPairSync('ed25519');const key=publicKey.export({type:'spki',format:'pem'}).toString('base64');
  let args;
  const url=await withServer(t,{env:{EDGE_DNS_ADMIN_TOKEN:'b'.repeat(48),EDGE_DNS_PUBLIC_KEY_B64:key,EDGE_DNS_ZONE_DIR:dir},activate:async input=>{args=input;return {activated:true,scope:'local-authoritative-server',serial:2026123001};}});
  const response=await fetch(url+'/v1/zones/activate',{method:'POST',headers:{authorization:'Bearer '+'b'.repeat(48),'content-type':'application/json'},body:JSON.stringify({zone:{zone:'example.org',tenantId:'tenant_edge01',revision:1,serial:2026123001},envelope:{algorithm:'Ed25519'}})});
  assert.equal(response.status,200);assert.equal(args.zoneFile,path.join(dir,'example.org.zone'));assert.ok(args.publicKey.includes('BEGIN PUBLIC KEY'));
  const audit=await fs.readFile(path.join(dir,'activation-audit.jsonl'),'utf8');
  assert.match(audit,/example\.org/);assert.match(audit,/local-authoritative-server/);
});
test('rejects unsafe zone paths before invoking the activation adapter',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-authority-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {publicKey}=generateKeyPairSync('ed25519');const key=publicKey.export({type:'spki',format:'pem'}).toString('base64');
  let called=false;
  const url=await withServer(t,{env:{EDGE_DNS_ADMIN_TOKEN:'c'.repeat(48),EDGE_DNS_PUBLIC_KEY_B64:key,EDGE_DNS_ZONE_DIR:dir},activate:async()=>{called=true;return {activated:true};}});
  const response=await fetch(url+'/v1/zones/activate',{method:'POST',headers:{authorization:'Bearer '+'c'.repeat(48),'content-type':'application/json'},body:JSON.stringify({zone:{zone:'../escape'},envelope:{}})});
  assert.equal(response.status,400);assert.equal(called,false);
});

test('serializes authority activation transactions so Knot never receives concurrent config writes',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-authority-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {publicKey}=generateKeyPairSync('ed25519');const key=publicKey.export({type:'spki',format:'pem'}).toString('base64');
  let active=0,maxActive=0;
  const url=await withServer(t,{env:{EDGE_DNS_ADMIN_TOKEN:'d'.repeat(48),EDGE_DNS_PUBLIC_KEY_B64:key,EDGE_DNS_ZONE_DIR:dir},activate:async({zone})=>{
    active++;maxActive=Math.max(maxActive,active);
    await new Promise(resolve=>setTimeout(resolve,25));
    active--;return {activated:true,scope:'local-authoritative-server',zone:zone.zone,serial:zone.serial};
  }});
  const headers={authorization:'Bearer '+'d'.repeat(48),'content-type':'application/json'};
  const send=zone=>fetch(url+'/v1/zones/activate',{method:'POST',headers,body:JSON.stringify({zone:{zone,tenantId:'tenant_edge01',revision:1,serial:2026123001},envelope:{algorithm:'Ed25519'}})});
  const responses=await Promise.all([send('one.example.org'),send('two.example.org')]);
  assert.deepEqual(responses.map(response=>response.status),[200,200]);
  assert.equal(maxActive,1);
});

test('verifies domain ownership TXT through two independent public resolvers',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'izakhono-authority-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {publicKey}=generateKeyPairSync('ed25519');const key=publicKey.export({type:'spki',format:'pem'}).toString('base64');
  const expected='izakhono-verification=challenge-token-0123456789abcdef';
  const queried=[];
  const url=await withServer(t,{env:{EDGE_DNS_ADMIN_TOKEN:'v'.repeat(48),EDGE_DNS_PUBLIC_KEY_B64:key,EDGE_DNS_ZONE_DIR:dir},command:async(bin,args)=>{
    const resolver=args.find(x=>x.startsWith('@')).slice(1);queried.push(resolver);
    return {stdout:'"'+expected+'"\\n',stderr:''};
  }});
  const response=await fetch(url+'/v1/zones/verify-ownership',{method:'POST',headers:{authorization:'Bearer '+'v'.repeat(48),'content-type':'application/json'},body:JSON.stringify({recordName:'_izakhono-verification.example.org',expectedValue:expected})});
  const body=await response.json();
  assert.equal(response.status,200);assert.equal(body.verified,true);
  assert.deepEqual(queried.sort(),['1.1.1.1','8.8.8.8']);
});
