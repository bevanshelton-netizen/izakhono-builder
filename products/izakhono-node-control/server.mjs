import http from 'node:http';
import https from 'node:https';
import { readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomBytes, randomUUID, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import os from 'node:os';

const PORT = Number(process.env.PORT || 8790);
const HOST = process.env.HOST || '127.0.0.1';
const STORE = resolve(process.env.NODE_CONTROL_STORE || './data/control-plane.json');
const BOOTSTRAP = process.env.NODE_CONTROL_BOOTSTRAP_TOKEN || '';
const ADMIN = process.env.NODE_CONTROL_ADMIN_TOKEN || '';
const ACTIONS = new Set(['health.snapshot']);
const hash = value => createHash('sha256').update(value).digest('hex');
const equal = (a,b) => { const x=Buffer.from(String(a||'')); const y=Buffer.from(String(b||'')); return x.length===y.length && timingSafeEqual(x,y); };
const sign = (secret, value) => createHmac('sha256', Buffer.from(secret,'base64')).update(JSON.stringify(value)).digest('hex');
const now = () => new Date().toISOString();
let state = { version: 1, nodes: [], jobs: [] };
let writeQueue = Promise.resolve();

async function load() {
  try { state = JSON.parse(await readFile(STORE,'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; await persist(); }
}
function persist() {
  writeQueue = writeQueue.then(async () => {
    await mkdir(dirname(STORE), { recursive: true });
    const tmp = STORE + '.tmp';
    await writeFile(tmp, JSON.stringify(state,null,2), { mode: 0o600 });
    await chmod(tmp,0o600);
    const { rename } = await import('node:fs/promises');
    await rename(tmp,STORE);
  });
  return writeQueue;
}
const json = (res,status,body) => { res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); res.end(JSON.stringify(body)); };
async function body(req,limit=32768) {
  const chunks=[]; let size=0;
  for await (const c of req) { size+=c.length; if(size>limit) return null; chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}'); } catch { return null; }
}
function bearer(req) { return String(req.headers.authorization||'').replace(/^Bearer\s+/i,''); }
function nodeFor(req) { const token=bearer(req); return state.nodes.find(n=>equal(n.tokenHash,hash(token))); }
function authAdmin(req) { return Boolean(ADMIN) && equal(bearer(req),ADMIN); }

export async function handle(req,res) {
  const url = new URL(req.url||'/', 'http://localhost');
  if(req.method==='GET' && url.pathname==='/health') return json(res,200,{ok:true,product:'IZAKHONO NODE CONTROL',version:'0.1.0',engine:'independent',nodes:state.nodes.length,queuedJobs:state.jobs.filter(j=>j.status==='queued').length});
  if(req.method==='POST' && url.pathname==='/api/v1/nodes/enroll') {
    if(!BOOTSTRAP || !equal(req.headers['x-bootstrap-token'],BOOTSTRAP)) return json(res,401,{ok:false,error:'bootstrap_authentication_required'});
    const input=await body(req); if(!input || typeof input.name!=='string' || !input.name.trim()) return json(res,400,{ok:false,error:'node_name_required'});
    const token=randomBytes(32).toString('base64url'), signingSecret=randomBytes(32).toString('base64');
    const node={id:randomUUID(),name:input.name.trim().slice(0,80),platform:String(input.platform||'unknown').slice(0,40),arch:String(input.arch||'unknown').slice(0,40),agentVersion:String(input.agentVersion||'0.1.0').slice(0,20),tokenHash:hash(token),signingSecret,lastSeenAt:now(),status:'online',createdAt:now(),lastHealth:null};
    state.nodes.push(node); await persist();
    return json(res,201,{ok:true,node:{id:node.id,name:node.name},credentials:{token,signingSecret},warning:'Store these credentials securely. They are returned only once.'});
  }
  if(req.method==='GET' && url.pathname==='/api/v1/agent/jobs') {
    const node=nodeFor(req); if(!node) return json(res,401,{ok:false,error:'node_authentication_required'});
    node.lastSeenAt=now(); node.status='online';
    const jobs=state.jobs.filter(j=>j.nodeId===node.id && j.status==='queued').slice(0,10);
    for(const job of jobs){ job.status='leased'; job.leasedAt=now(); job.signature=sign(node.signingSecret,{id:job.id,action:job.action,payload:job.payload,issuedAt:job.createdAt}); }
    await persist();
    return json(res,200,{ok:true,jobs:jobs.map(({id,action,payload,createdAt,signature})=>({id,action,payload,issuedAt:createdAt,signature}))});
  }
  const resultMatch=url.pathname.match(/^\/api\/v1\/agent\/jobs\/([0-9a-f-]+)\/result$/i);
  if(req.method==='POST' && resultMatch) {
    const node=nodeFor(req); if(!node) return json(res,401,{ok:false,error:'node_authentication_required'});
    const input=await body(req); const job=state.jobs.find(j=>j.id===resultMatch[1]&&j.nodeId===node.id);
    if(!input || !job || job.status!=='leased') return json(res,404,{ok:false,error:'active_job_not_found'});
    const completedAt=String(input.completedAt||'');
    const expected=sign(node.signingSecret,{id:job.id,status:input.status,result:input.result,completedAt});
    if(!equal(expected,input.signature)) return json(res,401,{ok:false,error:'invalid_result_signature'});
    job.status=input.status==='succeeded'?'succeeded':'failed'; job.result=input.result??null; job.completedAt=completedAt; node.lastSeenAt=now();
    if(job.action==='health.snapshot'&&job.status==='succeeded') node.lastHealth=job.result;
    await persist(); return json(res,200,{ok:true,jobId:job.id,status:job.status});
  }
  if(req.method==='GET' && url.pathname==='/api/v1/admin/nodes') {
    if(!authAdmin(req)) return json(res,401,{ok:false,error:'admin_authentication_required'});
    return json(res,200,{ok:true,nodes:state.nodes.map(({id,name,platform,arch,agentVersion,status,lastSeenAt,createdAt,lastHealth})=>({id,name,platform,arch,agentVersion,status,lastSeenAt,createdAt,lastHealth}))});
  }
  if(req.method==='POST' && url.pathname==='/api/v1/admin/jobs') {
    if(!authAdmin(req)) return json(res,401,{ok:false,error:'admin_authentication_required'});
    const input=await body(req); if(!input || !state.nodes.some(n=>n.id===input.nodeId)) return json(res,404,{ok:false,error:'node_not_found'});
    if(!ACTIONS.has(input.action)) return json(res,400,{ok:false,error:'action_not_allowed',allowed:[...ACTIONS]});
    const job={id:randomUUID(),nodeId:input.nodeId,action:input.action,payload:input.payload&&typeof input.payload==='object'?input.payload:{},status:'queued',createdAt:now()};
    state.jobs.push(job); await persist(); return json(res,202,{ok:true,job:{id:job.id,nodeId:job.nodeId,action:job.action,status:job.status,createdAt:job.createdAt}});
  }
  return json(res,404,{ok:false,error:'not_found'});
}

await load();
if(!ADMIN || !BOOTSTRAP) throw new Error('NODE_CONTROL_ADMIN_TOKEN and NODE_CONTROL_BOOTSTRAP_TOKEN are required.');
const tlsCert=process.env.NODE_CONTROL_TLS_CERT, tlsKey=process.env.NODE_CONTROL_TLS_KEY;
if(process.env.NODE_ENV==='production' && (!tlsCert||!tlsKey)) throw new Error('Production requires NODE_CONTROL_TLS_CERT and NODE_CONTROL_TLS_KEY (HTTPS).');
const server=tlsCert&&tlsKey
  ? https.createServer({cert:await readFile(tlsCert),key:await readFile(tlsKey)},(req,res)=>void handle(req,res))
  : http.createServer((req,res)=>void handle(req,res));
server.listen(PORT,HOST,()=>console.log('IZAKHONO_NODE_CONTROL_READY '+JSON.stringify({host:HOST,port:PORT,https:Boolean(tlsCert&&tlsKey),store:STORE})));
