/**
 * IZAKHONO-owned PostgreSQL adapter. Pool implementation is injected by the
 * HOST/NODE runtime so this product package does not choose an external DB.
 */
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
   const result=await pool.query("select current_database() as database,current_setting('server_version') as version,r.rolsuper as is_superuser,r.rolbypassrls as bypass_rls from pg_roles r where r.rolname=current_user");
   const row=result.rows?.[0];
   const safe=!!row&&row.is_superuser===false&&row.bypass_rls===false;
   return {healthy:safe===true,evidenceRef:row?("postgres:"+row.database+":"+row.version):"" ,roleSafe:safe};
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
