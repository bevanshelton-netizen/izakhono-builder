import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { authorizeBuildRequest } from './authorization-broker.mjs';
import { createPostgresBuildStore } from './postgres-build-store.mjs';

const MAX_BODY=64*1024;
const send=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"});res.end(JSON.stringify(data))};
const same=(a,b)=>{const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&x.length>0&&crypto.timingSafeEqual(x,y)};

async function readBody(req) {
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY)throw Object.assign(new Error('Request body exceeds 64 KiB'),{status:413});chunks.push(chunk)}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}catch{throw Object.assign(new Error('Request body must be valid JSON'),{status:400})}
}

export function createAuthorizationBrokerServer({policy,privateKey,keyId,store,adminToken,host='127.0.0.1'}={}) {
  if(!adminToken||!store||!privateKey||!keyId)throw new TypeError('Broker token, signing key, key ID and durable store are required');
  if(!['127.0.0.1','::1','localhost'].includes(host))throw new TypeError('Build authorization broker may bind only to loopback');
  return http.createServer(async(req,res)=>{
    try{
      const url=new URL(req.url||'/', 'http://localhost');
      if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{ok:true,service:'IZAKHONO HOST Build Authorization Broker',version:'1.0.0',network:'loopback-only'});
      if(req.method!=='POST'||url.pathname!=='/v1/authorize')return send(res,404,{ok:false,error:'Not found'});
      const supplied=req.headers.authorization?.replace(/^Bearer\s+/i,'')||'';
      if(!same(supplied,adminToken))return send(res,401,{ok:false,error:'Broker authentication failed'});
      const request=await readBody(req);
      const result=await authorizeBuildRequest(request,{policy,privateKey,keyId,store});
      return send(res,result.ok?201:result.code==='REPLAY'?409:result.code==='BROKER_NOT_CONFIGURED'||result.code==='BROKER_STORE_FAILURE'?503:403,result);
    }catch(error){return send(res,error.status||500,{ok:false,error:error.message||'Internal broker error'})}
  });
}

async function main() {
  const required=['DATABASE_URL','BUILD_BROKER_ADMIN_TOKEN','BUILD_BROKER_SIGNING_KEY_PEM','BUILD_BROKER_KEY_ID','BUILD_AUTH_POLICY_JSON'];
  const missing=required.filter(key=>!process.env[key]);
  if(missing.length)throw new Error('Missing required broker environment: '+missing.join(', '));
  const policy=JSON.parse(process.env.BUILD_AUTH_POLICY_JSON);
  const privateKey=crypto.createPrivateKey(process.env.BUILD_BROKER_SIGNING_KEY_PEM.replaceAll('\\n','\n'));
  const {default:pg}=await import('pg');
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:5,idleTimeoutMillis:30000,connectionTimeoutMillis:5000});
  const store=createPostgresBuildStore(pool);
  await store.initialize();
  const host=process.env.BUILD_BROKER_BIND||'127.0.0.1';
  const port=Number(process.env.BUILD_BROKER_PORT||8084);
  if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('BUILD_BROKER_PORT must be between 1024 and 65535');
  const server=createAuthorizationBrokerServer({policy,privateKey,keyId:process.env.BUILD_BROKER_KEY_ID,store,adminToken:process.env.BUILD_BROKER_ADMIN_TOKEN,host});
  server.listen(port,host,()=>console.log('IZAKHONO HOST build broker listening on '+host+':'+port));
  for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(async()=>{await pool.end();process.exit(0)}));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(error=>{console.error('Build broker startup failed:',error.message);process.exit(1)});
