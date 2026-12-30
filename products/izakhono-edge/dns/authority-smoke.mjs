import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createPrivateKey } from 'node:crypto';
import { signZoneBundle } from './zone-contract.mjs';

const token=process.env.EDGE_DNS_ADMIN_TOKEN||'';
const privateKeyPath=process.env.EDGE_DNS_TEST_PRIVATE_KEY||'';
const baseUrl=process.env.EDGE_DNS_AGENT_URL||'http://127.0.0.1:8288';
assert.ok(token.length>=32,'EDGE_DNS_ADMIN_TOKEN must be configured');
assert.ok(privateKeyPath,'EDGE_DNS_TEST_PRIVATE_KEY must point to the CI-only Ed25519 private key');
const privateKey=createPrivateKey(await readFile(privateKeyPath));
const runId=String(process.env.GITHUB_RUN_ID||Date.now()).replace(/[^0-9]/g,'').slice(-12);
const zone={
  schemaVersion:1,
  tenantId:'tenant_ci001',
  revision:1,
  createdAt:new Date().toISOString(),
  ownershipVerifiedAt:new Date().toISOString(),
  ownershipProofId:'proof_ci001',
  zone:'edge-ci-'+runId+'.example.org',
  serial:Math.floor(Date.now()/1000),
  ttl:300,
  nameservers:['ns1.dns.example.org','ns2.dns.example.org'],
  records:[{type:'A',name:'@',value:'1.1.1.1',ttl:300}]
};
const envelope=signZoneBundle(zone,privateKey);
const response=await fetch(baseUrl+'/v1/zones/activate',{
  method:'POST',
  headers:{authorization:'Bearer '+token,'content-type':'application/json'},
  body:JSON.stringify({zone,envelope})
});
const result=await response.json();
assert.equal(response.status,200,JSON.stringify(result));
assert.equal(result.ok,true,JSON.stringify(result));
assert.equal(result.activated,true,JSON.stringify(result));
assert.equal(result.scope,'local-authoritative-server');
assert.equal(result.serial,zone.serial);
process.stdout.write(JSON.stringify({ok:true,zone:zone.zone,serial:result.serial,scope:result.scope,zoneConfigured:result.zoneConfigured})+'\n');
