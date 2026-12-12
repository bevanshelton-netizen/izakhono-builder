import os from 'node:os';
import { readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHmac, timingSafeEqual } from 'node:crypto';

const CONFIG=resolve(process.env.NODE_CONTROL_AGENT_CONFIG||'./node-agent.json');
const interval=Math.max(2000,Number(process.env.NODE_CONTROL_POLL_MS||5000));
const equal=(a,b)=>{const x=Buffer.from(String(a||''));const y=Buffer.from(String(b||''));return x.length===y.length&&timingSafeEqual(x,y);};
const signature=(secret,value)=>createHmac('sha256',Buffer.from(secret,'base64')).update(JSON.stringify(value)).digest('hex');
async function loadConfig(){const c=JSON.parse(await readFile(CONFIG,'utf8'));if(!c.controlUrl||!c.nodeId||!c.token||!c.signingSecret)throw new Error('Agent config is incomplete.');const u=new URL(c.controlUrl);if(u.protocol!=='https:'&&!['localhost','127.0.0.1','::1'].includes(u.hostname))throw new Error('Agent requires HTTPS except for loopback development.');return {...c,controlUrl:c.controlUrl.replace(/\/$/,'')};}
async function request(config,path,options={}){const response=await fetch(config.controlUrl+path,{...options,headers:{...(options.headers||{}),authorization:'Bearer '+config.token,'content-type':'application/json'},signal:AbortSignal.timeout(15000)});const data=await response.json();if(!response.ok)throw new Error(data.error||'control_plane_request_failed');return data;}
function snapshot(){const total=os.totalmem(),free=os.freemem();return {hostname:os.hostname(),platform:os.platform(),release:os.release(),arch:os.arch(),uptimeSeconds:Math.floor(os.uptime()),cpuCount:os.cpus().length,memory:{totalBytes:total,freeBytes:free,usedPercent:Math.round((total-free)/total*1000)/10},loadAverage:os.loadavg(),capturedAt:new Date().toISOString()};}
async function execute(config,job){const unsigned={id:job.id,action:job.action,payload:job.payload,issuedAt:job.issuedAt};if(!equal(signature(config.signingSecret,unsigned),job.signature))throw new Error('invalid_job_signature');if(job.action==='health.snapshot')return snapshot();throw new Error('action_not_supported_by_agent');}
async function saveConfig(config){await mkdir(dirname(CONFIG),{recursive:true});await writeFile(CONFIG,JSON.stringify(config,null,2),{mode:0o600});await chmod(CONFIG,0o600);}
const config=await loadConfig();
console.log('IZAKHONO_NODE_AGENT_READY '+config.nodeId);
while(true){
  try{
    const {jobs=[]}=await request(config,'/api/v1/agent/jobs');
    for(const job of jobs){
      let status='succeeded',result;
      try{result=await execute(config,job);}catch(error){status='failed';result={error:error.message};}
      const completedAt=new Date().toISOString();
      const unsigned={id:job.id,status,result,completedAt};
      await request(config,'/api/v1/agent/jobs/'+encodeURIComponent(job.id)+'/result',{method:'POST',body:JSON.stringify({...unsigned,signature:signature(config.signingSecret,unsigned)})});
      console.log('JOB '+job.id+' '+status);
    }
  }catch(error){console.error('CONTROL_PLANE_UNAVAILABLE '+error.message);}
  await new Promise(resolve=>setTimeout(resolve,interval));
}
