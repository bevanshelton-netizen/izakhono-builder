import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { Readable } from 'node:stream';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';

import { signEdgeConfig } from '../src/config-contract.mjs';

// Node's fetch implementation intentionally ignores an overridden Host header.
// EDGE virtual-host tests therefore use node:http so the HTTP Host header is
// actually sent while the TCP connection remains on the local test port.
function fetch(url, options = {}) {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: '127.0.0.1',
      port: Number(target.port),
      path: target.pathname + target.search,
      method: options.method || 'GET',
      headers: options.headers || {},
      agent: false
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(Buffer.from(chunk)));
      response.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: response.statusCode,
          ok: response.statusCode >= 200 && response.statusCode < 300,
          headers: { get: name => response.headers[String(name).toLowerCase()] ?? null },
          text: async () => body,
          json: async () => JSON.parse(body)
        });
      });
    });
    req.on('error', reject);
    if (options.body && typeof options.body.getReader === 'function') {
      Readable.fromWeb(options.body).pipe(req);
    } else {
      req.end(options.body);
    }
  });
}

async function freePort() {
  const s = createServer(); s.listen(0, '127.0.0.1'); await once(s, 'listening');
  const port = s.address().port; await new Promise(resolve => s.close(resolve)); return port;
}
async function startServer(port, env) {
  const child = spawn(process.execPath, ['server.mjs'], { cwd: new URL('.', import.meta.url), env: { ...process.env, EDGE_ROUTES_JSON: '{}', PORT: String(port), EDGE_VALKEY_URL: '', ...env }, stdio: ['ignore','pipe','pipe'] });
  let output = ''; child.stdout.on('data', c => output += c); child.stderr.on('data', c => output += c);
  const base = `http://127.0.0.1:${port}`;
  for (let i=0;i<100;i++) { if (child.exitCode !== null) throw new Error(output); try { if ((await fetch(base+'/health')).ok) return { child, base }; } catch {} await new Promise(r=>setTimeout(r,30)); }
  child.kill(); throw new Error('edge did not start '+output);
}
async function stop(child) { if (child.exitCode !== null) return; child.kill('SIGTERM'); await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,1500))]); }
test('edge rejects unknown hosts, enforces limits and routes only configured upstreams', async () => {
  const upstreamPort = await freePort(), edgePort = await freePort();
  const upstream = createServer((req,res) => { res.writeHead(200, {'content-type':'text/plain'}); res.end('origin:'+req.url); });
  upstream.listen(upstreamPort,'127.0.0.1'); await once(upstream,'listening');
  let edge;
  try {
    edge = await startServer(edgePort, { EDGE_ROUTES_JSON: JSON.stringify({ 'site.example.test': { upstream: `http://127.0.0.1:${upstreamPort}` } }), EDGE_RATE_MAX:'2', EDGE_RATE_WINDOW_MS:'60000' });
    let r = await fetch(edge.base+'/health'); assert.equal(r.status,200);
    r = await fetch(edge.base+'/', { headers:{host:'unknown.example.test'} }); assert.equal(r.status,421);
    r = await fetch(edge.base+'/hello', { headers:{host:'site.example.test'} }); assert.equal(r.status,200); assert.equal(await r.text(),'origin:/hello');
    r = await fetch(edge.base+'/again', { headers:{host:'site.example.test'} }); assert.equal(r.status,200);
    r = await fetch(edge.base+'/blocked', { headers:{host:'site.example.test'} }); assert.equal(r.status,429);
  } finally { if(edge) await stop(edge.child); await new Promise(resolve=>upstream.close(resolve)); }
});
test('edge fails closed when an upstream is missing and protects cache purge', async () => {
  const port=await freePort(); let edge;
  try {
    edge=await startServer(port,{EDGE_ROUTES_JSON:'{}',EDGE_ADMIN_TOKEN:'test-edge-secret'});
    let r=await fetch(edge.base+'/_edge/cache/purge',{method:'POST'}); assert.equal(r.status,401);
    r=await fetch(edge.base+'/',{headers:{host:'unknown.example.test'}}); assert.equal(r.status,421);
    r=await fetch(edge.base+'/_edge/cache/purge',{method:'POST',headers:{authorization:'Bearer test-edge-secret'}}); assert.equal(r.status,200);
  } finally { if(edge) await stop(edge.child); }
});

test('wildcard host and explicit path routes select only the configured service', async () => {
  const originPort=await freePort(), contactPort=await freePort(), edgePort=await freePort();
  const makeOrigin=(label)=>createServer((req,res)=>{res.writeHead(200,{'content-type':'text/plain'});res.end(label+':'+req.url);});
  const origin=makeOrigin('origin'), contact=makeOrigin('contact');
  origin.listen(originPort,'127.0.0.1'); contact.listen(contactPort,'127.0.0.1');
  await Promise.all([once(origin,'listening'),once(contact,'listening')]);
  let edge;
  try {
    edge=await startServer(edgePort,{EDGE_ROUTES_JSON:JSON.stringify({
      '*.example.test':{upstream:`http://127.0.0.1:${originPort}`,pathRoutes:[{prefix:'/api/contact',upstream:`http://127.0.0.1:${contactPort}`}]}
    })});
    let r=await fetch(edge.base+'/home',{headers:{host:'tenant.example.test'}});
    assert.equal(r.status,200); assert.equal(await r.text(),'origin:/home');
    r=await fetch(edge.base+'/api/contact?source=site',{headers:{host:'tenant.example.test'}});
    assert.equal(r.status,200); assert.equal(await r.text(),'contact:/api/contact?source=site');
  } finally {
    if(edge) await stop(edge.child);
    await Promise.all([new Promise(resolve=>origin.close(resolve)),new Promise(resolve=>contact.close(resolve))]);
  }
});
test('edge rejects request bodies larger than the configured streaming limit', async () => {
  const originPort=await freePort(), edgePort=await freePort();
  const origin=createServer((req,res)=>{req.resume();req.on('end',()=>{res.writeHead(200);res.end('accepted');});});
  origin.listen(originPort,'127.0.0.1'); await once(origin,'listening');
  let edge;
  try {
    edge=await startServer(edgePort,{EDGE_ROUTES_JSON:JSON.stringify({'site.example.test':`http://127.0.0.1:${originPort}`}),EDGE_MAX_BODY_BYTES:'8'});
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('123456789')); controller.close(); }
    });
    const r=await fetch(edge.base+'/upload',{method:'POST',headers:{host:'site.example.test','content-type':'text/plain'},body,duplex:'half'});
    assert.equal(r.status,413);
  } finally {
    if(edge) await stop(edge.child);
    await new Promise(resolve=>origin.close(resolve));
  }
});

test('gateway loads only valid signed tenant configuration bundles', async () => {
  const port=await freePort(), dir=await mkdtemp(path.join(os.tmpdir(),'izakhono-edge-signed-'));
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const config={schemaVersion:1,revision:1,tenantId:'tenant_edge01',zone:'example.test',createdAt:new Date().toISOString(),routes:[{hostname:'app.example.test',origin:'https://127.0.0.1:1',wafPolicyId:'waf_edge01',cacheMode:'static-only'}]};
  const envelope=signEdgeConfig(config,privateKey);
  await writeFile(path.join(dir,'tenant_edge01.json'),JSON.stringify({schemaVersion:1,tenantId:config.tenantId,revision:1,config,signature:envelope}));
  let edge;
  try {
    edge=await startServer(port,{EDGE_CONFIG_DIR:dir,EDGE_CONFIG_PUBLIC_KEY_B64:Buffer.from(publicKey.export({type:'spki',format:'pem'})).toString('base64')});
    const health=await (await fetch(edge.base+'/health')).json();
    assert.equal(health.routes,1); assert.equal(health.signed_tenants,1);
    const unknown=await fetch(edge.base+'/',{headers:{host:'unknown.example.test'}}); assert.equal(unknown.status,421);
    const known=await fetch(edge.base+'/',{headers:{host:'app.example.test'}}); assert.equal(known.status,502);
  } finally { if(edge) await stop(edge.child); await rm(dir,{recursive:true,force:true}); }
});

test('gateway refuses invalid signed tenant configuration at startup', async () => {
  const port=await freePort(), dir=await mkdtemp(path.join(os.tmpdir(),'izakhono-edge-invalid-'));
  try {
    const config={schemaVersion:1,revision:1,tenantId:'tenant_edge01',zone:'example.test',createdAt:new Date().toISOString(),routes:[{hostname:'app.example.test',origin:'https://127.0.0.1:1',wafPolicyId:'waf_edge01',cacheMode:'static-only'}]};
    await writeFile(path.join(dir,'tenant_edge01.json'),JSON.stringify({schemaVersion:1,tenantId:config.tenantId,revision:1,config,signature:{algorithm:'Ed25519',digest:'0'.repeat(64),signature:'invalid'}}));
    const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),EDGE_CONFIG_DIR:dir,EDGE_CONFIG_PUBLIC_KEY_B64:Buffer.from('not-a-key').toString('base64')},stdio:['ignore','pipe','pipe']});
    const exit=await Promise.race([once(child,'exit'),new Promise(resolve=>setTimeout(()=>resolve(null),1500))]);
    if(exit===null){child.kill('SIGTERM');assert.fail('gateway must fail closed on invalid signed configuration');}
    assert.notEqual(child.exitCode,0);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('forwarded client IP is used only with the private Caddy attestation', async () => {
  const originPort=await freePort(), edgePort=await freePort();
  const origin=createServer((req,res)=>{res.writeHead(200);res.end('ok');});
  origin.listen(originPort,'127.0.0.1'); await once(origin,'listening');
  let edge;
  try {
    edge=await startServer(edgePort,{
      EDGE_ROUTES_JSON:JSON.stringify({'site.example.test':`http://127.0.0.1:${originPort}`}),
      EDGE_TRUSTED_PROXY_SECRET:'private-proxy-secret',EDGE_RATE_MAX:'1',EDGE_RATE_WINDOW_MS:'60000'
    });
    const request=(ip,attestation='private-proxy-secret')=>fetch(edge.base+'/',{headers:{
      host:'site.example.test','x-forwarded-for':ip,'x-edge-trusted-proxy':attestation
    }});
    assert.equal((await request('198.51.100.10')).status,200);
    assert.equal((await request('198.51.100.10')).status,429,'same authenticated client IP is rate limited');
    assert.equal((await request('198.51.100.11')).status,200,'a different authenticated client IP has a separate bucket');
  } finally {
    if(edge) await stop(edge.child);
    await new Promise(resolve=>origin.close(resolve));
  }
});

test('public static assets are cached while cookie-bearing requests bypass shared cache', async () => {
  const originPort=await freePort(), edgePort=await freePort();
  let hits=0;
  const origin=createServer((req,res)=>{hits++;res.writeHead(200,{'content-type':'application/javascript'});res.end('window.izakhono=true;');});
  origin.listen(originPort,'127.0.0.1'); await once(origin,'listening');
  let edge;
  try {
    edge=await startServer(edgePort,{EDGE_ROUTES_JSON:JSON.stringify({'site.example.test':{upstream:`http://127.0.0.1:${originPort}`,cacheSeconds:60}})});
    const request=(headers={})=>fetch(edge.base+'/app.js',{headers:{host:'site.example.test',...headers}});
    let r=await request(); assert.equal(r.status,200); await r.text();
    r=await request(); assert.equal(r.headers.get('x-izakhono-cache'),'HIT'); await r.text();
    assert.equal(hits,1,'public static asset is served from cache');
    await request({cookie:'session=private'}); await request({cookie:'session=private'});
    assert.equal(hits,3,'cookie-bearing requests bypass shared cache');
  } finally {
    if(edge) await stop(edge.child);
    await new Promise(resolve=>origin.close(resolve));
  }
});
