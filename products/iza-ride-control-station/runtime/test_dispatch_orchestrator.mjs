import test from 'node:test'
import assert from 'node:assert/strict'
import { createDispatchOrchestrator } from './dispatch-orchestrator.mjs'

const now = Date.parse('2026-12-09T20:00:00Z')
const request = {
  entity_id:'iza-ride', provider_id:'provider-0001', driver_ref:'driver-0001',
  vehicle_ref:'vehicle-0001', trip_id:'trip-000001', idempotency_key:'offer-trip-000001',
  service_category:'standard', offer:{pickup_ref:'pickup-1',dropoff_ref:'dropoff-1'}
}
const navReceipt = {eligible:true,entity_id:'iza-ride',provider_id:'provider-0001',source:'NAV_LIVE_CHECK',policy_version:'nav-provider-registry-1.0'}
const assignment = (overrides={}) => ({
  verified:true,status:'ACTIVE',entity_id:'iza-ride',provider_id:'provider-0001',
  driver_ref:'driver-0001',vehicle_ref:'vehicle-0001',service_category:'standard',
  assignment_id:'assignment-0001',verified_at:new Date(now-1000).toISOString(),
  expires_at:new Date(now+60_000).toISOString(),...overrides
})
function setup(overrides={}) {
  const calls=[]
  const orchestrator=createDispatchOrchestrator({
    navGate:{check:async value=>{calls.push(['nav',value]);return navReceipt}},
    verifyAssignment:async value=>{calls.push(['assignment',value]);return assignment()},
    createOffer:async value=>{calls.push(['offer',value]);return {created:true,offer_id:'offer-000001'}},
    now:()=>now,...overrides
  })
  return {orchestrator,calls}
}
test('creates an offer only after fresh NAV and assignment checks',async()=>{
 const {orchestrator,calls}=setup()
 const result=await orchestrator.createDriverOffer(request)
 assert.equal(result.created,true)
 assert.deepEqual(calls.map(c=>c[0]),['nav','assignment','offer'])
 assert.equal(calls[2][1].authorization.nav.source,'NAV_LIVE_CHECK')
 assert.equal(calls[2][1].authorization.assignment.source,'AUTHORITATIVE_ASSIGNMENT_CHECK')
 assert.equal(calls[2][1].idempotency_key,request.idempotency_key)
})
test('does not verify assignment or create offer if NAV holds',async()=>{
 let assignmentCalls=0,offerCalls=0
 const orchestrator=createDispatchOrchestrator({
  navGate:{check:async()=>{throw new Error('NAV unavailable; dispatch held')}},
  verifyAssignment:async()=>{assignmentCalls++;return assignment()},
  createOffer:async()=>{offerCalls++},now:()=>now
 })
 await assert.rejects(orchestrator.createDriverOffer(request),/NAV unavailable/)
 assert.equal(assignmentCalls,0);assert.equal(offerCalls,0)
})
test('does not create offer if assignment authority is unavailable or mismatched',async()=>{
 for(const result of [null,assignment({verified:false}),assignment({driver_ref:'driver-other'}),assignment({vehicle_ref:'vehicle-other'}),assignment({status:'SUSPENDED'})]) {
  let offerCalls=0
  const orchestrator=createDispatchOrchestrator({
   navGate:{check:async()=>navReceipt},verifyAssignment:async()=>result,
   createOffer:async()=>{offerCalls++},now:()=>now
  })
  await assert.rejects(orchestrator.createDriverOffer(request),/assignment is not verified/)
  assert.equal(offerCalls,0)
 }
})
test('holds stale or expired assignment authorization',async()=>{
 for(const result of [assignment({verified_at:new Date(now-61_000).toISOString()}),assignment({expires_at:new Date(now-1).toISOString()}),assignment({verified_at:new Date(now+6*60_000).toISOString()})]) {
  let offerCalls=0
  const orchestrator=createDispatchOrchestrator({navGate:{check:async()=>navReceipt},
   verifyAssignment:async()=>result,createOffer:async()=>{offerCalls++},now:()=>now})
  await assert.rejects(orchestrator.createDriverOffer(request),/stale or expired/)
  assert.equal(offerCalls,0)
 }
})
test('rejects missing authority adapters and invalid request fields',async()=>{
 assert.throws(()=>createDispatchOrchestrator({navGate:{check:async()=>navReceipt},createOffer:async()=>{}}),/assignment verifier/)
 const {orchestrator}=setup()
 await assert.rejects(orchestrator.createDriverOffer({...request,service_category:'not-a-category'}),/service_category/)
 await assert.rejects(orchestrator.createDriverOffer({...request,driver_ref:'x'}),/driver_ref/)
})
test('holds when NAV returns a forged or mismatched authorization receipt',async()=>{
 let offerCalls=0
 const orchestrator=createDispatchOrchestrator({navGate:{check:async()=>({...navReceipt,provider_id:'provider-other'})},
  verifyAssignment:async()=>assignment(),createOffer:async()=>{offerCalls++},now:()=>now})
 await assert.rejects(orchestrator.createDriverOffer(request),/NAV authorization receipt is invalid/)
 assert.equal(offerCalls,0)
})
