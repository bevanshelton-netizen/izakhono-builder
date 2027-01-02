import test from "node:test";
import assert from "node:assert/strict";
import { createIzaRideRuntime } from "../runtime.mjs";

function pool(){
 const state={queries:[],released:0,ended:false};
 class Pool{
  constructor(options){state.options=options;}
  async query(sql){state.queries.push(sql);return {rows:[{database:"iza_ride",version:"17",is_superuser:false,bypass_rls:false,schema_ready:true,migration_count:6}]};}
  async connect(){return {query:async sql=>{state.queries.push(sql);return {rows:[]};},release:()=>state.released++};}
  async end(){state.ended=true;}
 }
 return {Pool,state};
}
function services(){
 return {
  fortress:{authenticate:async()=>null,authorize:async()=>({decision:"deny"}),audit:async()=>{}},
  nav:{getProviderClearance:async()=>null},identity:{getPassengerIdentity:async()=>null},
  routing:{resolvePlace:async()=>null,getRoute:async()=>null},
  payments:{createIntent:async()=>null,verifyWebhook:async()=>({verified:false})},
  safety:{createIncident:async()=>null,notifyOnCall:async()=>null},
  notifications:{send:async()=>null},
  configuration:{getFarePolicy:async()=>null,getDispatchPolicy:async()=>null,getPaymentPolicy:async()=>null}
 };
}
test("runtime composition injects IZAKHONO services and owns the PostgreSQL adapter",async()=>{
 const p=pool();const runtime=createIzaRideRuntime({Pool:p.Pool,databaseUrl:"postgres://private",services:services()});
 assert.equal(runtime.readiness.state,"configured_unverified");
 const db=await runtime.verifyDatabase();assert.equal(db.healthy,true);assert.match(db.evidenceRef,/postgres:iza_ride:17/);
 await runtime.close();assert.equal(p.state.ended,true);
});
test("runtime composition fails closed when a required native service is missing",()=>{
 const p=pool();const s=services();delete s.nav;
 assert.throws(()=>createIzaRideRuntime({Pool:p.Pool,databaseUrl:"postgres://private",services:s}),e=>e.code==="IZA_RIDE_RUNTIME_INCOMPLETE");
});
test("runtime composition refuses unsafe PostgreSQL roles",async()=>{
 const p=pool();const Unsafe=class extends p.Pool{async query(sql){return {rows:[{database:"iza_ride",version:"17",is_superuser:true,bypass_rls:false,schema_ready:true,migration_count:6}]};}};
 const runtime=createIzaRideRuntime({Pool:Unsafe,databaseUrl:"postgres://private",services:services()});
 await assert.rejects(()=>runtime.verifyDatabase(),e=>e.code==="OWNED_DATABASE_NOT_READY");
 await runtime.close();
});
