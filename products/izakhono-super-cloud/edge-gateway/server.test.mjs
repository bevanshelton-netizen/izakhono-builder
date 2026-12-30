import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';

async function freePort() {
  const s = createServer(); s.listen(0, '127.0.0.1'); await once(s, 'listening');
  const port = s.address().port; await new Promise(resolve => s.close(resolve)); return port;
}
async function startServer(port, env) {
  const child = spawn(process.execPath, ['server.mjs'], { cwd: new URL('.', import.meta.url), env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore','pipe','pipe'] });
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
