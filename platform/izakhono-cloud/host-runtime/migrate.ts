import {Pool} from 'pg';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const databaseUrl=process.env.CLOUD_DATABASE_URL||'';
if(!databaseUrl)throw new Error('CLOUD_DATABASE_URL is required');
const production=process.env.NODE_ENV==='production';
const ssl=process.env.CLOUD_DATABASE_SSL==='true'?{rejectUnauthorized:true}:false;
if(production&&!ssl)throw new Error('TLS verification to PostgreSQL is required in production');
const pool=new Pool({connectionString:databaseUrl,ssl,max:2,connectionTimeoutMillis:5000});
const migrationsDir=fileURLToPath(new URL('../migrations/postgres/',import.meta.url));
async function main(){
 const client=await pool.connect();
 try{
  await client.query('SELECT pg_advisory_lock($1)',[74120261204]);
  await client.query('CREATE TABLE IF NOT EXISTS cloud_schema_migrations(version TEXT PRIMARY KEY,checksum CHAR(64) NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const files=(await readdir(migrationsDir)).filter(x=>/^\\d{4}_[a-z0-9_]+\\.sql$/.test(x)).sort();
  for(const file of files){
   const sql=await readFile(join(migrationsDir,file),'utf8');
   const checksum=createHash('sha256').update(sql).digest('hex');
   const prior=await client.query<{checksum:string}>('SELECT checksum FROM cloud_schema_migrations WHERE version=$1',[file]);
   if(prior.rows[0]){
    if(prior.rows[0].checksum!==checksum)throw new Error('Applied migration checksum changed: '+file);
    continue;
   }
   process.stdout.write('Applying '+file+'\\n');
   await client.query(sql);
   await client.query('INSERT INTO cloud_schema_migrations(version,checksum) VALUES($1,$2)',[file,checksum]);
  }
  process.stdout.write('IZAKHONO CLOUD database migrations are current\\n');
 }finally{
  try{await client.query('SELECT pg_advisory_unlock($1)',[74120261204]);}finally{client.release();}
 }
}
main().catch(error=>{process.stderr.write(String(error)+'\\n');process.exitCode=1;}).finally(()=>pool.end());
