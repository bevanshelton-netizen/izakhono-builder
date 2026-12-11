import test from 'node:test'
import assert from 'node:assert/strict'
import { createNavRouteClient } from './nav-route-client.mjs'

const route={ok:true,source:'owned',engine:'valhalla',distance:12000,duration:900,
 geometry:{type:'LineString',coordinates:[[28.0,-26.0],[28.1,-26.1]]},legs:[{steps:[]}]}
test('requests route from the configured owned NAV endpoint with correct coordinate order',async()=>{
 let requested
 const client=createNavRouteClient({baseUrl:'https://nav.izakhono.africa',fetchImpl:async(url,opts)=>{
  requested=new URL(url);assert.equal(opts.cache,'no-store');return new Response(JSON.stringify(route),{status:200})
 }})
 const result=await client.route({start:{lat:-26.1,lng:28.0},end:{lat:-26.2,lng:28.1}})
 assert.equal(requested.pathname,'/v1/route')
 assert.equal(requested.searchParams.get('start'),'28,-26.1')
 assert.equal(requested.searchParams.get('end'),'28.1,-26.2')
 assert.equal(result.engine,'valhalla')
})
test('fails closed when NAV is unavailable or response is incomplete',async()=>{
 const unavailable=createNavRouteClient({baseUrl:'https://nav.example',fetchImpl:async()=>new Response('{}',{status:503})})
 await assert.rejects(unavailable.route({start:{lat:0,lng:0},end:{lat:1,lng:1}}),/unavailable/)
 const incomplete=createNavRouteClient({baseUrl:'https://nav.example',fetchImpl:async()=>new Response(JSON.stringify({ok:true}),{status:200})})
 await assert.rejects(incomplete.route({start:{lat:0,lng:0},end:{lat:1,lng:1}}),/incomplete/)
})
test('rejects invalid coordinates, geometry, profile and insecure remote endpoints',async()=>{
 const client=createNavRouteClient({baseUrl:'https://nav.example',fetchImpl:async()=>new Response(JSON.stringify(route))})
 await assert.rejects(client.route({start:{lat:91,lng:0},end:{lat:1,lng:1}}),/coordinates/)
 await assert.rejects(client.route({start:{lat:0,lng:0},end:{lat:1,lng:1},profile:'aircraft'}),/profile/)
 const malformed={...route,geometry:{type:'LineString',coordinates:[[28,120],[28.1,-26.1]]}}
 const badGeometry=createNavRouteClient({baseUrl:'https://nav.example',fetchImpl:async()=>new Response(JSON.stringify(malformed))})
 await assert.rejects(badGeometry.route({start:{lat:0,lng:0},end:{lat:1,lng:1}}),/incomplete/)
 assert.throws(()=>createNavRouteClient({baseUrl:'http://nav.example'}),/HTTPS/)
})
test('keeps the timeout active while the response body is being read',async()=>{
 const client=createNavRouteClient({
  baseUrl:'https://nav.example',
  timeoutMs:100,
  fetchImpl:async(_url,{signal})=>({
   ok:true,
   json:()=>new Promise((resolve,reject)=>{
    if(signal.aborted) return reject(new Error('aborted'))
    signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true})
   }),
  }),
 })
 await assert.rejects(client.route({start:{lat:0,lng:0},end:{lat:1,lng:1}}),/unavailable/)
})
