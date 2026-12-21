import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { createNavAssignmentVerifier } from './nav-assignment-verifier.mjs'

const secret='dispatch-secret-that-is-at-least-thirty-two-bytes'
const request={entity_id:'iza-ride',provider_id:'provider-0001',driver_ref:'driver-0001',vehicle_ref:'vehicle-0001',service_category:'standard'}
const response={...request,verified:true,status:'ACTIVE',assignment_id:'assignment-0001',
 verified_at:'2026-12-09T20:00:00.000Z',expires_at:'2027-12-09T20:00:00.000Z'}
function check(url,opts) {
 const path=new URL(url).pathname, body=Buffer.from(opts.body)
 const digest=createHash('sha256').update(body).digest('hex')
 const canonical=[opts.headers['X-IZAKHONO-Timestamp'],opts.headers['X-IZAKHONO-Nonce'],'POST',path,digest].join('.')
 assert.equal(opts.headers['X-IZAKHONO-Client'],'dispatch')
 assert.equal(opts.headers['X-IZAKHONO-Signature'],createHmac('sha256',secret).update(canonical).digest('hex'))
 assert.equal(opts.cache,'no-store')
 assert.deepEqual(JSON.parse(body),request)
}
test('calls NAV assignment verification with authenticated uncached request',async()=>{
 let count=0
 const adapter=createNavAssignmentVerifier({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,
  now:()=>Date.parse('2026-12-09T20:00:00Z'),nonce:()=>('n-'+(++count)),
  fetchImpl:async(url,opts)=>{check(url,opts);return new Response(JSON.stringify(response),{status:200})}})
 const result=await adapter.verify(request)
 assert.equal(result.assignment_id,'assignment-0001')
 assert.equal(count,1)
})
test('holds on unavailable NAV assignment service',async()=>{
 const adapter=createNavAssignmentVerifier({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,
  fetchImpl:async()=>new Response('{}',{status:503})})
 await assert.rejects(adapter.verify(request),/dispatch held/)
})
test('rejects mismatched or inactive assignment response',async()=>{
 for(const value of [{...response,vehicle_ref:'vehicle-other'},{...response,status:'SUSPENDED'},{...response,verified:false}]) {
  const adapter=createNavAssignmentVerifier({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,
   fetchImpl:async()=>new Response(JSON.stringify(value),{status:200})})
  await assert.rejects(adapter.verify(request),/dispatch held/)
 }
})
test('rejects insecure remote URL and missing scope',async()=>{
 assert.throws(()=>createNavAssignmentVerifier({baseUrl:'http://nav.example',dispatchHmacSecret:secret}),/HTTPS/)
 const adapter=createNavAssignmentVerifier({baseUrl:'https://nav.internal',dispatchHmacSecret:secret})
 await assert.rejects(adapter.verify({entity_id:'iza-ride'}),/complete assignment/)
})

test('holds dispatch when assignment verification exceeds the configured timeout',async()=>{
 const adapter=createNavAssignmentVerifier({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,timeoutMs:100,
  fetchImpl:(_url,opts)=>new Promise((_resolve,reject)=>{
   opts.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  })})
 await assert.rejects(adapter.verify(request),/timed out or transport failed; dispatch held/)
})
test('rejects unsafe assignment timeout configuration and malformed responses',async()=>{
 assert.throws(()=>createNavAssignmentVerifier({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,timeoutMs:50}),/timeout/)
 const adapter=createNavAssignmentVerifier({baseUrl:'https://nav.internal',dispatchHmacSecret:secret,
  fetchImpl:async()=>new Response('{not-json',{status:200})})
 await assert.rejects(adapter.verify(request),/response was invalid; dispatch held/)
})
