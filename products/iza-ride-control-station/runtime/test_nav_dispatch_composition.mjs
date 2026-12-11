import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, createHash } from 'node:crypto'
import { createNavBackedDispatchOrchestrator } from './nav-dispatch-composition.mjs'

const navSecret='nav-dispatch-secret-that-is-at-least-thirty-two-bytes'
const registrySecret='registry-dispatch-secret-that-is-thirty-two-bytes'
const now=Date.parse('2026-12-09T20:00:00Z')
const request={entity_id:'iza-ride',provider_id:'provider-0001',driver_ref:'driver-0001',
 vehicle_ref:'vehicle-0001',trip_id:'trip-000001',idempotency_key:'offer-000001',
 service_category:'standard',offer:{pickup_ref:'p1',dropoff_ref:'d1'}}
function mockNav() {
 return async(url,opts)=>{
  const path=new URL(url).pathname, body=Buffer.from(opts.body)
  const digest=createHash('sha256').update(body).digest('hex')
  const canonical=[opts.headers['X-IZAKHONO-Timestamp'],opts.headers['X-IZAKHONO-Nonce'],'POST',path,digest].join('.')
  const expected=createHmac('sha256',new URL(url).hostname==='nav.internal'?navSecret:registrySecret).update(canonical).digest('hex')
  assert.equal(opts.headers['X-IZAKHONO-Client'],'dispatch')
  assert.equal(opts.headers['X-IZAKHONO-Signature'],expected)
  assert.equal(opts.cache,'no-store')
  const payload=JSON.parse(body)
  if(path==='/v1/providers/provider-0001/eligibility') {
   assert.equal(new URL(url).hostname,'nav.internal')
   assert.deepEqual(payload,{entity_id:'iza-ride',service_category:'standard'})
   return new Response(JSON.stringify({eligible:true,decision:'ELIGIBLE',provider_status:'ACTIVE',reasons:[],policy_version:'nav-1'}),{status:200})
  }
  assert.equal(path,'/v1/assignments/verify')
  assert.equal(new URL(url).hostname,'registry.internal')
  assert.deepEqual(payload,{entity_id:'iza-ride',provider_id:'provider-0001',driver_ref:'driver-0001',vehicle_ref:'vehicle-0001',service_category:'standard'})
  return new Response(JSON.stringify({...payload,verified:true,status:'ACTIVE',assignment_id:'assignment-0001',
   verified_at:new Date(now).toISOString(),expires_at:new Date(now+60_000).toISOString()}),{status:200})
 }
}
test('composes fresh NAV provider and assignment checks before durable offer writer',async()=>{
 const calls=[]
 const orchestrator=createNavBackedDispatchOrchestrator({navBaseUrl:'https://nav.internal',registryBaseUrl:'https://registry.internal',
  navDispatchHmacSecret:navSecret,registryDispatchHmacSecret:registrySecret,now:()=>now,fetchImpl:mockNav(),
  createOffer:async offer=>{calls.push(offer);return {created:true}}})
 const result=await orchestrator.createDriverOffer(request)
 assert.equal(result.created,true)
 assert.equal(calls.length,1)
 assert.equal(calls[0].authorization.assignment.assignment_id,'assignment-0001')
})
test('does not call durable offer writer when NAV assignment verification is held',async()=>{
 let offers=0
 const fetchImpl=async(url,opts)=>{
  if(new URL(url).pathname.includes('/eligibility'))
   return new Response(JSON.stringify({eligible:true,decision:'ELIGIBLE',provider_status:'ACTIVE',reasons:[]}),{status:200})
  return new Response('{}',{status:403})
 }
 const orchestrator=createNavBackedDispatchOrchestrator({navBaseUrl:'https://nav.internal',registryBaseUrl:'https://registry.internal',
  navDispatchHmacSecret:navSecret,registryDispatchHmacSecret:registrySecret,now:()=>now,fetchImpl,createOffer:async()=>{offers++}})
 await assert.rejects(orchestrator.createDriverOffer(request),/dispatch held/)
 assert.equal(offers,0)
})

test('requires a separate private registry URL instead of silently reusing NAV',()=>{
 assert.throws(()=>createNavBackedDispatchOrchestrator({navBaseUrl:'https://nav.internal',
  navDispatchHmacSecret:navSecret,registryDispatchHmacSecret:registrySecret,createOffer:async()=>({created:true})}),/private registry base URL/)
})

test('rejects reuse of NAV signing key for the private assignment registry',()=>{
 assert.throws(()=>createNavBackedDispatchOrchestrator({navBaseUrl:'https://nav.internal',registryBaseUrl:'https://registry.internal',
  navDispatchHmacSecret:navSecret,registryDispatchHmacSecret:navSecret,createOffer:async()=>({created:true})}),/distinct dispatch HMAC secrets/)
})
