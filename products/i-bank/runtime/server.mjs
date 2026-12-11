import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(here, '..');

const mimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp']
]);

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https:; script-src 'self' 'unsafe-inline'; font-src 'self' data: https:; connect-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('Cache-Control', 'no-store');
}

export function createIBankRuntime({ root = defaultRoot } = {}) {
  const webRoot = path.resolve(root);
  return http.createServer(async (req, res) => {
    securityHeaders(res);
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400);
      return res.end('Bad request');
    }

    if (pathname === '/healthz') {
      const body = JSON.stringify({
        service: 'i-bank-prototype-runtime',
        status: 'prototype',
        ready: true,
        money_movement_enabled: false,
        sponsor_bank_connected: false,
        fortress_connected: false
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(method === 'HEAD' ? undefined : body);
    }

    if (pathname.includes('\\0') || pathname.split('/').some(segment => segment === '..')) {
      res.writeHead(400);
      return res.end('Bad request');
    }

    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = path.resolve(webRoot, relative);
    if (target !== webRoot && !target.startsWith(webRoot + path.sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    try {
      const stat = await fs.stat(target);
      if (!stat.isFile()) throw new Error('not a file');
      const body = await fs.readFile(target);
      res.writeHead(200, {
        'Content-Type': mimeTypes.get(path.extname(target).toLowerCase()) || 'application/octet-stream',
        'Content-Length': body.length
      });
      return res.end(method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(404);
      return res.end('Not found');
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  createIBankRuntime().listen(port, host, () => {
    process.stdout.write(`I-BANK prototype runtime listening on ${host}:${port}\n`);
  });
}
