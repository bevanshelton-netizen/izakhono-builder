import crypto from 'node:crypto';
import pg from 'pg';
import { createPostgresBuildStore } from '../build-boundary/postgres-build-store.mjs';
import { createAuthorizationBrokerServer } from '../build-boundary/authorization-broker-http.mjs';

const required=['DATABASE_URL','BUILD_BROKER_ADMIN_TOKEN','BUILD_BROKER_SIGNING_KEY_PEM','BUILD_BROKER_KEY_ID','BUILD_AUTH_POLICY_JSON'];
const missing=required.filter(key=>!process.env[key]);
if(missing.length)throw new Error('Missing required broker environment: '+missing.join(', '));
const policy=JSON.parse(process.env.BUILD_AUTH_POLICY_JSON);
const privateKey=crypto.createPrivateKey(process.env.BUILD_BROKER_SIGNING_KEY_PEM.replaceAll('\\n','\n'));
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:5,idleTimeoutMillis:30000,connectionTimeoutMillis:5000});
const store=createPostgresBuildStore(pool);
await store.initialize();
const host=process.env.BUILD_BROKER_BIND||'127.0.0.1';
const port=Number(process.env.BUILD_BROKER_PORT||8084);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('BUILD_BROKER_PORT must be between 1024 and 65535');
const server=createAuthorizationBrokerServer({policy,privateKey,keyId:process.env.BUILD_BROKER_KEY_ID,store,adminToken:process.env.BUILD_BROKER_ADMIN_TOKEN,host});
server.listen(port,host,()=>console.log('IZAKHONO HOST build broker listening on '+host+':'+port));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(async()=>{await pool.end();process.exit(0)}));
