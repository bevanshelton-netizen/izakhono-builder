/**
 * IZAKHONO-owned PostgreSQL adapter. Pool implementation is injected by the
 * HOST/NODE runtime so this product package does not choose an external DB.
 */
export const REQUIRED_MIGRATIONS=Object.freeze([
 "0001_iza_ride_core","0002_dispatch_safety","0003_fortress_tenant_hardening",
 "0004_nav_tenant_foreign_keys","0005_ride_type_and_capacity","0006_schema_readiness","0007_server_bound_quote_tokens"
]);
export function createPostgresAdapter({Pool,connectionString,ssl,max=10}={}){
 if(typeof Pool!=="function")throw new Error("IZAKHONO_POSTGRES_POOL_REQUIRED");
 if(typeof connectionString!=="string"||!connectionString.trim())throw new Error("IZAKHONO_DATABASE_URL_REQUIRED");
 const pool=new Pool({
  connectionString,
  ...(ssl===undefined?{}:{ssl}),
  max,
  application_name:"iza-ride",
  statement_timeout:15000,
  idle_in_transaction_session_timeout:15000,
  allowExitOnIdle:false,
 });
 return Object.freeze({
  async ping(){
   let result;
   try{
    result=await pool.query(
     "select current_database() as database,current_setting('server_version') as version,r.rolsuper as is_superuser,r.rolbypassrls as bypass_rls,to_regclass('public.ride_trips') is not null as schema_ready,(select count(*)::int from ride_schema_migrations where version=any($1::text[])) as migration_count",
     [REQUIRED_MIGRATIONS]
    );
   }catch(error){
    return {healthy:false,evidenceRef:"",roleSafe:false,schemaReady:false,reason:"SCHEMA_OR_DATABASE_UNAVAILABLE"};
   }
   const row=result.rows?.[0];
   const roleSafe=!!row&&row.is_superuser===false&&row.bypass_rls===false;
   const schemaReady=!!row&&row.schema_ready===true&&row.migration_count===REQUIRED_MIGRATIONS.length;
   return {
    healthy:roleSafe&&schemaReady,
    evidenceRef:row?("postgres:"+row.database+":"+row.version+":"+row.migration_count+"/"+REQUIRED_MIGRATIONS.length):"",
    roleSafe,
    schemaReady,
    migrationCount:row?.migration_count??0,
   };
  },
  async transaction(callback){
   if(typeof callback!=="function")throw new TypeError("transaction callback required");
   const client=await pool.connect();
   let begun=false;
   try{
    await client.query("BEGIN");begun=true;
    const tx=Object.freeze({query:(sql,params=[])=>client.query(sql,params)});
    const result=await callback(tx);
    await client.query("COMMIT");begun=false;
    return result;
   }catch(error){
    if(begun){try{await client.query("ROLLBACK");}catch{}}
    throw error;
   }finally{client.release();}
  },
  async close(){await pool.end();}
 });
}
