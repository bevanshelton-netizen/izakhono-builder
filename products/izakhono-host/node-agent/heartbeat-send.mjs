#!/usr/bin/env node
import crypto from 'node:crypto';

const endpoint = process.env.IZAKHONO_HEARTBEAT_RECEIVER_URL || '';
const secret = process.env.IZAKHONO_HEARTBEAT_HMAC_SECRET || '';
const nodeId = process.env.IZAKHONO_NODE_ID || '';
const bindingId = process.env.IZAKHONO_NODE_BINDING_ID || '';

if (!endpoint.startsWith('https://') || Buffer.byteLength(secret) < 32 || !nodeId || !bindingId) {
  process.stderr.write('HTTPS receiver URL, 32-byte HMAC secret, NODE identity and approved binding ID are required.\n');
  process.exit(2);
}
let body = '';
for await (const chunk of process.stdin) {
  body += chunk;
  if (Buffer.byteLength(body) > 32768) {
    process.stderr.write('Heartbeat payload exceeds 32 KiB.\n');
    process.exit(2);
  }
}
let payload;
try { payload = JSON.parse(body); } catch {
  process.stderr.write('Heartbeat input is not valid JSON.\n');
  process.exit(2);
}
if (payload?.node?.id !== nodeId) {
  process.stderr.write('Heartbeat logical NODE identity mismatch.\n');
  process.exit(2);
}
const timestamp = String(Math.floor(Date.now() / 1000));
const nonce = crypto.randomBytes(24).toString('hex');
const signature = crypto.createHmac('sha256', secret)
  .update(Buffer.concat([Buffer.from(timestamp + '.' + nonce + '.' + nodeId + '.' + bindingId + '.'), Buffer.from(body)]))
  .digest('hex');

try {
  const response = await fetch(endpoint.replace(/\/$/, '') + '/v1/heartbeats', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-izakhono-timestamp': timestamp,
      'x-izakhono-nonce': nonce,
      'x-izakhono-signature': signature,
      'x-izakhono-node-id': nodeId,
      'x-izakhono-binding-id': bindingId
    },
    body
  });
  const result = await response.text();
  if (!response.ok) {
    process.stderr.write('Receiver rejected heartbeat: HTTP ' + response.status + ' ' + result.slice(0, 500) + '\n');
    process.exit(1);
  }
  process.stdout.write(result.slice(0, 1000) + '\n');
} catch (error) {
  process.stderr.write('Heartbeat delivery failed: ' + error.message + '\n');
  process.exit(1);
}
