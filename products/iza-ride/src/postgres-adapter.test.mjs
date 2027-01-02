import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresAdapter } from "./postgres-adapter.mjs";

function fakePoolFactory({pingRow={database:"iza_ride",version:"17",is_superuser:false,bypass_rls:false,schema_ready:true,migration_count:7},failAt=null}={}){
 const state={queries:[],released:0,ended:false};
 class Pool{
  constructor(options){state.options=options;}
  async query(sql,params){state.queries.push([sql,params]);if(sql.startsWith("select current_database"))return {rows:[pingRow]};return {rows:[]};}
  async connect(){return {query:async(sql,params)=>{state.queries.push([sql,params]);if(sql===failAt)throw new Error("db failure");return {rows:[]};},release:()=>{state.released++;}};}
  async end(){state.ended=true;}
 }
 return {Pool,state};
}
test("PostgreSQL adapter requires an injected pool and private connection string",()=>{
 assert.throws(()=>createPostgresAdapter({connectionString:"postgres://secret"}),/POOL_REQUIRED/);
 assert.throws(()=>createPostgresAdapter({Pool:class{},connectionString:" "}),/DATABASE_URL_REQUIRED/);
});
test("database health rejects superuser or BYPASSRLS roles",async()=>{
 const {Pool}=fakePoolFactory({pingRow:{database:"iza_ride",version:"17",is_superuser:true,bypass_rls:false}});
 const db=createPostgresAdapter({Pool,connectionString:"postgres://private"});
 const health=await db.ping();assert.equal(health.healthy,false);assert.equal(health.roleSafe,false);await db.close();
});
test("transaction commits and always releases its connection",async()=>{
 const {Pool,state}=fakePoolFactory();const db=createPostgresAdapter({Pool,connectionString:"postgres://private"});
 const result=await db.transaction(async tx=>{await tx.query("select 1",[1]);return "ok";});
 assert.equal(result,"ok");assert.deepEqual(state.queries.map(x=>x[0]),["BEGIN","select 1","COMMIT"]);assert.equal(state.released,1);
});
test("transaction rolls back on query failure and releases connection",async()=>{
 const {Pool,state}=fakePoolFactory({failAt:"broken query"});const db=createPostgresAdapter({Pool,connectionString:"postgres://private"});
 await assert.rejects(()=>db.transaction(tx=>tx.query("broken query")),/db failure/);
 assert.deepEqual(state.queries.map(x=>x[0]),["BEGIN","broken query","ROLLBACK"]);assert.equal(state.released,1);
});
test("pool receives bounded timeouts and an application identity",()=>{
 const {Pool,state}=fakePoolFactory();createPostgresAdapter({Pool,connectionString:"postgres://private",max:4});
 assert.equal(state.options.application_name,"iza-ride");assert.equal(state.options.max,4);assert.equal(state.options.statement_timeout,15000);assert.equal(state.options.idle_in_transaction_session_timeout,15000);
});

test("database health rejects an incomplete migration chain",async()=>{
 const {Pool}=fakePoolFactory({pingRow:{database:"iza_ride",version:"17",is_superuser:false,bypass_rls:false,schema_ready:true,migration_count:5}});
 const db=createPostgresAdapter({Pool,connectionString:"postgres://private"});
 const health=await db.ping();assert.equal(health.healthy,false);assert.equal(health.schemaReady,false);assert.equal(health.migrationCount,5);await db.close();
});
