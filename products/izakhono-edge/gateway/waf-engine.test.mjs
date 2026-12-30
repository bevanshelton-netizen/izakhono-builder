import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectRequest } from './waf-engine.mjs';

test('WAF baseline permits normal application requests', () => {
  assert.deepEqual(inspectRequest({method:'GET',url:'/products?page=2',headers:{accept:'text/html'}}),{allowed:true,ruleId:null});
});
test('WAF baseline rejects traversal and malformed encoded paths', () => {
  assert.equal(inspectRequest({url:'/a/%2e%2e/.env'}).allowed,false);
  assert.equal(inspectRequest({url:'/%zz'}).ruleId,'EDGE-HTTP-004');
});
test('WAF baseline blocks common reconnaissance paths', () => {
  assert.equal(inspectRequest({url:'/.git/config'}).ruleId,'EDGE-RECON-001');
  assert.equal(inspectRequest({url:'/wp-admin'}).ruleId,'EDGE-RECON-001');
});
test('WAF baseline blocks obvious injection markers in query strings', () => {
  assert.equal(inspectRequest({url:'/search?q=%3Cscript%3Ealert(1)%3C/script%3E'}).ruleId,'EDGE-INJECT-001');
  assert.equal(inspectRequest({url:'/items?sort=union%20select%20password'}).ruleId,'EDGE-INJECT-001');
});
test('WAF baseline enforces method and header bounds', () => {
  assert.equal(inspectRequest({method:'TRACE',url:'/'}).ruleId,'EDGE-HTTP-001');
  assert.equal(inspectRequest({url:'/',headers:Object.fromEntries(Array.from({length:101},(_,i)=>['x-'+i,'1']))}).ruleId,'EDGE-HTTP-005');
});
