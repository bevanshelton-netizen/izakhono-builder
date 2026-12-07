import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

async function freePort() {
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

test('scheduler, deployment, domain and policy engines fail closed without admin credentials', async () => {
  const engines = [
    ['scheduler-engine', '/v1/status'],
    ['deployment-engine', '/v1/status'],
    ['domain-engine', '/v1/status'],
    ['policy-engine', '/v1/status']
  ];

  for (const [name, protectedPath] of engines) {
    const port = await freePort();
    const child = spawn(process.execPath, [new URL(`./${name}/server.mjs`, import.meta.url).pathname], {
      env: { ...process.env, PORT: String(port), SUPER_CLOUD_ADMIN_TOKEN: '' },
      stdio: 'ignore'
    });
    const base = `http://127.0.0.1:${port}`;
    try {
      let ready = false;
      for (let attempt = 0; attempt < 40; attempt++) {
        try {
          const response = await fetch(`${base}/health`);
          if (response.ok) { ready = true; break; }
        } catch {}
        await delay(100);
      }
      assert.equal(ready, true, `${name} did not become ready`);
      const protectedResponse = await fetch(`${base}${protectedPath}`);
      assert.equal(protectedResponse.status, 401, `${name} must reject unauthenticated admin requests`);
    } finally {
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), delay(2000)]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }
});
