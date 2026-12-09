import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, createHash } from 'node:crypto'
import { createNavDispatchGate } from './nav-dispatch-gate.mjs'

const secret='dispatch-secret-that-is-at-least-thirty-two-bytes'
const fixedNow=()=>Date.parse('2026-12-09T18:00:00Z')
function verifyRequest(url, options) {
  const path=new URL(url).pathname
  const body=Buffer.from(options.body)
  const digest=createHash('sha256').update(body).digest('hex')
  const msg=`${options.headers['X-IZAKHONO-Timestamp']}.${options.headers['X-IZAKHONO-Nonce']}.POST.${path}.${digest}`
  const expected=createHmac('sha256',secret).update(msg).digest('hex')
  assert.equal(options.headers['X-IZAKHONO-Client'],'dispatch')
  assert.equal(options.headers['X-IZAKHONO-Signature'],expected)
  assert.equal(options.cache,'no-store')
}
test('checks NAV on every dispatch attempt with a signed uncached request',async()=>{
 let calls=0
 const gate=createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,now:fixedNow,nonce:()=>`nonce-${++calls}`,
  fetchImpl:async(url,options)=>{verifyRequest(url,options);return new Response(JSON.stringify({
   eligible:true,decision:'ELIGIBLE',provider_status:'ACTIVE',reasons:[],policy_version:'nav-provider-registry-1.0'
  }),{status:200})}})
 const one=await gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'standard'})
 const two=await gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'standard'})
 assert.equal(one.source,'NAV_LIVE_CHECK')
 assert.equal(calls,2)
})
test('holds dispatch when provider is not eligible, active or fully clear',async()=>{
 for(const result of [
  {eligible:false,decision:'SAFE_HOLD',provider_status:'UNDER_REVIEW',reasons:['scan_pending']},
  {eligible:true,decision:'ELIGIBLE',provider_status:'UNDER_REVIEW',reasons:[]},
  {eligible:true,decision:'ELIGIBLE',provider_status:'ACTIVE',reasons:['evidence_pending']},
 ]) {
  const gate=createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,now:fixedNow,
   fetchImpl:async()=>new Response(JSON.stringify(result),{status:200})})
  await assert.rejects(gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'standard'}),/dispatch held/)
 }
})
test('holds dispatch when NAV is unavailable or returns an error',async()=>{
 const gate=createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,now:fixedNow,
  fetchImpl:async()=>new Response('{}',{status:503})})
 await assert.rejects(gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'standard'}),/dispatch held/)
})
test('rejects invalid provider identifiers and insecure remote endpoints',async()=>{
 const gate=createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,now:fixedNow,fetchImpl:async()=>new Response()})
 await assert.rejects(gate.check({entity_id:'iza-ride',provider_id:'x',service_category:'standard'}),/provider_id/)
 assert.throws(()=>createNavDispatchGate({baseUrl:'http://nav.example',dispatchHmacSecret:secret}),/HTTPS/)
})

test('holds dispatch when NAV request exceeds the configured timeout',async()=>{
 const gate=createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,now:fixedNow,timeoutMs:100,
  fetchImpl:(_url,options)=>new Promise((_resolve,reject)=>{
   options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  })})
 await assert.rejects(gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'standard'}),/timed out or transport failed; dispatch held/)
})
test('rejects unsafe NAV timeout configuration',()=>{
 assert.throws(()=>createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,timeoutMs:50}),/timeout/)
 assert.throws(()=>createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,timeoutMs:30001}),/timeout/)
})
test('holds dispatch when NAV returns malformed JSON',async()=>{
 const gate=createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,now:fixedNow,
  fetchImpl:async()=>new Response('{not-json',{status:200})})
 await assert.rejects(gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'standard'}),/response was invalid; dispatch held/)
})

test('requires a valid requested service category',async()=>{
 const gate=createNavDispatchGate({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,now:fixedNow,fetchImpl:async()=>new Response('{}',{status:200})})
 await assert.rejects(gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'standard'}),/Valid entity_id/)
 await assert.rejects(gate.check({entity_id:'iza-ride',provider_id:'provider-0001',service_category:'luxury'}),/Valid entity_id/)
})
