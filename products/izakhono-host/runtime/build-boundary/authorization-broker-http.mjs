import http from 'node:http';
import crypto from 'node:crypto';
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
  if(typeof adminToken!=='string'||adminToken.length<32||!store||!privateKey||!keyId)throw new TypeError('A 32-character broker token, signing key, key ID and durable store are required');
  if(privateKey.asymmetricKeyType!=='ed25519')throw new TypeError('Broker signing key must be Ed25519');
  if(!/^[A-Za-z0-9._:-]{3,160}$/.test(keyId))throw new TypeError('Broker key ID is invalid');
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
      return send(res,result.ok?201:result.code==='REPLAY'?409:result.code==='BROKER_NOT_CONFIGURED'||result.code==='BROKER_STORE_FAILURE'||result.code==='POLICY_UNAVAILABLE'?503:403,result);
    }catch(error){const status=error.status===400||error.status===413?error.status:500;return send(res,status,{ok:false,error:status===500?'Internal broker error':error.message})}
  });
}

