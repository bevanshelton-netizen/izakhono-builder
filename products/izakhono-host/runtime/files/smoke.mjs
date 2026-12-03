import assert from 'node:assert/strict';

const base = process.env.FILES_SMOKE_URL;
const token = process.env.HOST_FILES_ADMIN_TOKEN;
const customerId = process.env.FILES_SMOKE_CUSTOMER_ID;
if (!base || !token || !customerId) throw new Error('Set FILES_SMOKE_URL, HOST_FILES_ADMIN_TOKEN and FILES_SMOKE_CUSTOMER_ID');
const auth = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
const health = await fetch(base + '/health');
assert.equal(health.status, 200);
const bytes = Buffer.from('IZAKHONO FILES smoke test ' + Date.now());
const init = await fetch(base + '/api/files/uploads', { method: 'POST', headers: auth, body: JSON.stringify({
  customer_id: customerId, filename: 'izakhono-files-smoke.txt', content_type: 'text/plain', size_bytes: bytes.length
}) });
assert.equal(init.status, 201, await init.text());
const upload = await init.json();
const put = await fetch(upload.upload_url, { method: 'PUT', headers: { authorization: 'Bearer ' + upload.upload_token, 'content-type': 'application/octet-stream' }, body: bytes });
assert.equal(put.status, 201, await put.text());
const linkResponse = await fetch(base + '/api/files/' + upload.file_id + '/links', { method: 'POST', headers: auth, body: JSON.stringify({ expires_in_hours: 1, max_downloads: 1 }) });
assert.equal(linkResponse.status, 201, await linkResponse.text());
const link = await linkResponse.json();
const listed = await fetch(base + '/api/files/' + upload.file_id + '/links', { headers: { authorization: 'Bearer ' + token } });
assert.equal(listed.status, 200);
const listedBody = await listed.json();
assert.equal(listedBody.links.length, 1);
assert.equal(listedBody.links[0].id, link.link_id);
const downloaded = await fetch(link.url);
assert.equal(downloaded.status, 200);
assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes);
const replay = await fetch(link.url);
assert.equal(replay.status, 404);
const revoke = await fetch(base + '/api/files/links/' + link.link_id, { method: 'DELETE', headers: { authorization: 'Bearer ' + token } });
assert.equal(revoke.status, 200);
console.log('[PASS] IZAKHONO FILES upload, checksum, link listing, single-use download, replay rejection and revocation.');
