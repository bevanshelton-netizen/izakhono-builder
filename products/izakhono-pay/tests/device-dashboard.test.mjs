import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderDeviceDashboard, DEVICE_MANIFEST, DEVICE_ICON, DEVICE_SERVICE_WORKER } from '../src/device-dashboard.js';

test('I-PAY mobile workspace provides authenticated merchant workflows', () => {
  const html = renderDeviceDashboard('test-nonce');
  assert.match(html, /Merchant account ID/);
  assert.match(html, /Merchant API key/);
  assert.match(html, /\/v1\/merchants\//);
  assert.match(html, /\/v1\/payment-links/);
  assert.match(html, /navigator\.share/);
  assert.match(html, /navigator\.clipboard\.writeText/);
  assert.match(html, /printReceipt/);
  assert.match(html, /verified confirmation from the connected payment provider/);
});

test('I-PAY mobile workspace never persists merchant credentials or payment data', () => {
  const html = renderDeviceDashboard();
  assert.doesNotMatch(html, /localStorage|sessionStorage|indexedDB/);
  assert.match(html, /apiKey=''/);
  assert.match(html, /apiKey stays in this page's memory only/);
  assert.doesNotMatch(html, /PAN|CVV|card number input/i);
});

test('I-PAY PWA caches only its same-origin application shell', () => {
  assert.equal(DEVICE_MANIFEST.start_url, '/devices');
  assert.equal(DEVICE_MANIFEST.display, 'standalone');
  assert.match(DEVICE_ICON, /<svg/);
  assert.match(DEVICE_SERVICE_WORKER, /const SHELL=\['\/devices','\/device\.webmanifest','\/device-icon\.svg'\]/);
  assert.match(DEVICE_SERVICE_WORKER, /request\.method!=='GET'/);
  assert.match(DEVICE_SERVICE_WORKER, /url\.origin!==self\.location\.origin/);
  assert.match(DEVICE_SERVICE_WORKER, /ipay-device-/);
});

test('mobile workspace routes are wired with nonce CSP and restrictive browser permissions', async () => {
  const router = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.match(router, /renderDeviceDashboard\(nonce\)/);
  assert.match(router, /content-security-policy':pageCsp\(nonce\)/);
  assert.match(router, /default-src 'none'/);
  assert.match(router, /script-src 'nonce-/);
  assert.match(router, /camera=\(\), microphone=\(\), geolocation=\(\)/);
  assert.match(router, /service-worker-allowed':'\/'/);
});
