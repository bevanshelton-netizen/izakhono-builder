import assert from 'node:assert/strict';
import { createOwnerOverviewBff } from './owner-bff.mjs';

const path='/api/control-centre/v1/overview';
const url='https://owner.example'+path;
const token='a'.repeat(64);
const baseHeaders={origin:'https://owner.example',cookie:'izakhono_owner_session='+token};
const overview={schemaVersion:'1.0',evidenceState:'PARTIAL',summary:{applications:0,executionHosts:null,healthyNodes:null,openIncidents:null},inventory:[],approvals:[],recentOperations:[],sources:[]};
let captured;
const handler=createOwnerOverviewBff({
  resolveOwnerSession:async value=>value===token?{id:'owner-1',role:'owner',status:'active'}:null,
  hostBaseUrl:'https://host.example',
  hostRuntimeToken:'server-secret',
  fetchImpl:async (target,options)=>{
    captured={target:String(target),options};
    return new Response(JSON.stringify(overview),{status:200,headers:{'content-type':'application/json'}});
  }
});
const response=await handler(new Request(url,{headers:baseHeaders}));
assert.equal(response.status,200);
assert.deepEqual(await response.json(),overview);
assert.equal(captured.options.headers.authorization,'Bearer server-secret');
assert.equal(captured.options.redirect,'error');
assert.equal(captured.options.headers['cache-control'],'no-store');

assert.equal((await handler(new Request(url))).status,403);
assert.equal((await handler(new Request(url,{headers:{...baseHeaders,origin:'https://evil.example'}}))).status,403);
assert.equal((await handler(new Request(url,{headers:{...baseHeaders,authorization:'Bearer injected'}}))).status,400);
assert.equal((await handler(new Request(url,{method:'POST',headers:baseHeaders}))).status,405);
assert.equal((await handler(new Request('https://owner.example'+path+'?x=1',{headers:baseHeaders}))).status,404);
const unconfigured=createOwnerOverviewBff({hostBaseUrl:'https://host.example',hostRuntimeToken:'x'});
assert.equal((await unconfigured(new Request(url,{headers:baseHeaders}))).status,503);
const customer=createOwnerOverviewBff({
 resolveOwnerSession:async()=>({id:'customer-1',role:'customer',status:'active'}),
 hostBaseUrl:'https://host.example',hostRuntimeToken:'x'
});
assert.equal((await customer(new Request(url,{headers:baseHeaders}))).status,403);
const badHost=createOwnerOverviewBff({
 resolveOwnerSession:async()=>({id:'owner-1',role:'owner',status:'active'}),
 hostBaseUrl:'http://host.example',hostRuntimeToken:'x'
});
assert.equal((await badHost(new Request(url,{headers:baseHeaders}))).status,503);
console.log('IZAKHONO Control Centre owner BFF tests: PASS');
