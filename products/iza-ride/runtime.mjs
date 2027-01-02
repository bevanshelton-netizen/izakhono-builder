import { assertRuntimeAdapters, inspectRuntimeAdapters, RuntimeGateError } from "./src/runtime-contract.mjs";
import { createPostgresAdapter } from "./src/postgres-adapter.mjs";
import { createIzaRideServer } from "./server.mjs";

/**
 * Composition root for IZAKHONO HOST/NODE. The caller injects the actual
 * IZAKHONO-owned FORTRESS, NAV, identity, routing, I-Pay, safety, notification
 * and configuration service adapters. No vendor defaults are provided.
 */
export function createIzaRideRuntime({Pool,databaseUrl,ssl,maxPoolSize=10,services}={}){
 const database=createPostgresAdapter({Pool,connectionString:databaseUrl,ssl,max:maxPoolSize});
 const adapters={...(services||{}),database};
 const readiness=inspectRuntimeAdapters(adapters);
 try{assertRuntimeAdapters(adapters);}catch(error){void database.close().catch(()=>{});throw error;}
 const server=createIzaRideServer({adapters});
 return Object.freeze({
  server,
  adapters,
  readiness,
  async verifyDatabase(){
   const result=await database.ping();
   if(result.healthy!==true||!result.evidenceRef)throw new RuntimeGateError("OWNED_DATABASE_NOT_READY");
   return result;
  },
  async close(){
   try{
    if(server.listening)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
   }finally{await database.close();}
  }
 });
}
export async function startIzaRideRuntime(options={}){
 const runtime=createIzaRideRuntime(options);
 try{
  await runtime.verifyDatabase();
  const envPort=Number(process.env.PORT||8099);const host=options.host||"127.0.0.1",port=Number.isSafeInteger(options.port)&&options.port>=0&&options.port<=65535?options.port:(Number.isSafeInteger(envPort)&&envPort>=0&&envPort<=65535?envPort:8099);
  await new Promise((resolve,reject)=>{
   runtime.server.once("error",reject);
   runtime.server.listen(port,host,resolve);
  });
  return runtime;
 }catch(error){await runtime.close().catch(()=>{});throw error;}
}
