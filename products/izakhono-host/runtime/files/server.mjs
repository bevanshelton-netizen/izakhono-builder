import http from 'node:http';
import crypto from 'node:crypto';
import { Transform, PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Pool } from 'pg';
import { S3Client, PutObjectCommand, HeadBucketCommand, CreateBucketCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const PORT = Number(process.env.PORT || 8092);
const ADMIN_TOKEN = process.env.HOST_FILES_ADMIN_TOKEN || '';
const DATABASE_URL = process.env.DATABASE_URL || '';
const S3_ENDPOINT = process.env.S3_ENDPOINT || 'http://minio:9000';
const S3_BUCKET = process.env.S3_BUCKET || 'izakhono-files';
const S3_ACCESS_KEY = process.env.S3_ACCESS_KEY || '';
const S3_SECRET_KEY = process.env.S3_SECRET_KEY || '';
const MAX_FILE_BYTES = Number(process.env.MAX_FILE_BYTES || 25 * 1024 * 1024);
const MAX_LINK_HOURS = Number(process.env.MAX_LINK_HOURS || 168);
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
const READY = Boolean(ADMIN_TOKEN && DATABASE_URL && S3_ACCESS_KEY && S3_SECRET_KEY && PUBLIC_BASE_URL);
const pool = READY ? new Pool({ connectionString: DATABASE_URL, max: 8, connectionTimeoutMillis: 3000 }) : null;
const s3 = READY ? new S3Client({
  endpoint: S3_ENDPOINT, region: 'us-east-1', forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY }
}) : null;
let bucketReady = false;

function send(res, status, value, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(value));
}
function id(prefix) { return prefix + '_' + crypto.randomUUID().replaceAll('-', ''); }
function safeFilename(value) {
  const name = String(value || 'download').normalize('NFKC').replace(/[\\/\r\n\0\x00-\x1f\x7f"]/g, '_').trim().slice(0, 180);
  return name || 'download';
}
function authorized(req) {
  const supplied = Buffer.from(String(req.headers.authorization || ''), 'utf8');
  const expected = Buffer.from('Bearer ' + ADMIN_TOKEN, 'utf8');
  return ADMIN_TOKEN && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
async function readJson(req, limit = 64 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request too large'), { statusCode: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
async function audit(client, fileId, linkId, event, actor, detail = {}) {
  await client.query(
    'INSERT INTO host_file_audit_events(id,file_id,link_id,event_type,actor,request_id,detail_json) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [id('faud'), fileId || null, linkId || null, event, actor || 'operator', crypto.randomUUID(), JSON.stringify(detail)]
  );
}
async function ensureBucket() {
  if (bucketReady) return;
  try { await s3.send(new HeadBucketCommand({ Bucket: S3_BUCKET })); }
  catch (error) {
    if (error?.$metadata?.httpStatusCode !== 404 && error?.name !== 'NotFound' && error?.name !== 'NoSuchBucket') throw error;
    await s3.send(new CreateBucketCommand({ Bucket: S3_BUCKET }));
  }
  bucketReady = true;
}
async function health() {
  if (!READY) return false;
  await pool.query('SELECT 1');
  const schema = await pool.query("SELECT to_regclass('public.host_customers') AS customers, to_regclass('public.host_files') AS files");
  if (!schema.rows[0]?.customers || !schema.rows[0]?.files) throw new Error('HOST_SCHEMA_MIGRATIONS_REQUIRED');
  await ensureBucket();
  return true;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'IZAKHONO FILES', version: '0.1.0' });
  if (req.method === 'GET' && url.pathname === '/ready') {
    try { await health(); return send(res, 200, { ok: true, ready: true }); }
    catch { return send(res, 503, { ok: false, ready: false }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/d/')) {
    try {
      if (!READY) return send(res, 503, { ok: false, error: 'File service unavailable' });
      const rawToken = url.pathname.slice(3);
      if (!/^[A-Za-z0-9_-]{40,100}$/.test(rawToken)) return send(res, 404, { ok: false, error: 'Link unavailable' });
      const client = await pool.connect();
      let row;
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `UPDATE host_file_links l SET download_count = download_count + 1, last_downloaded_at = CURRENT_TIMESTAMP
           FROM host_files f
           WHERE l.token_hash = $1 AND l.file_id = f.id AND l.customer_id = f.customer_id
             AND l.revoked_at IS NULL AND l.expires_at > CURRENT_TIMESTAMP
             AND l.download_count < l.max_downloads AND f.status = 'active'
           RETURNING f.id AS file_id, f.object_key, f.original_filename, f.content_type, l.id AS link_id`,
          [hashToken(rawToken)]
        );
        row = result.rows[0];
        if (!row) { await client.query('ROLLBACK'); return send(res, 404, { ok: false, error: 'Link unavailable' }); }
        await audit(client, row.file_id, row.link_id, 'file.download', 'link:' + row.link_id);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      finally { client.release(); }
      let object;
      try { object = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: row.object_key })); }
      catch { return send(res, 404, { ok: false, error: 'Link unavailable' }); }
      const filename = safeFilename(row.original_filename);
      res.writeHead(200, {
        'content-type': row.content_type || 'application/octet-stream',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store',
        ...(object.ContentLength ? { 'content-length': String(object.ContentLength) } : {})
      });
      object.Body.pipe(res);
      return;
    } catch { return send(res, 500, { ok: false, error: 'Download failed' }); }
  }

  // Upload capabilities are separate from the administrative API token.
  const uploadMatch = url.pathname.match(/^\/api\/files\/([^/]+)\/content$/);
  if (req.method === 'PUT' && uploadMatch) {
    try {
      if (!READY) return send(res, 503, { ok: false, error: 'File service unavailable' });
      const fileId = uploadMatch[1];
      const capability = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (!/^[A-Za-z0-9_-]{40,100}$/.test(capability)) return send(res, 404, { ok: false, error: 'Upload unavailable' });
      const found = await pool.query("SELECT * FROM host_files WHERE id=$1 AND status='pending_upload' AND upload_token_hash=$2 AND upload_expires_at > CURRENT_TIMESTAMP", [fileId, hashToken(capability)]);
      const file = found.rows[0];
      if (!file) return send(res, 404, { ok: false, error: 'Upload unavailable' });
      const declared = Number(req.headers['content-length']);
      if (!Number.isSafeInteger(declared) || declared !== Number(file.size_bytes) || declared > MAX_FILE_BYTES) return send(res, 400, { ok: false, error: 'Upload size mismatch' });
      const hash = crypto.createHash('sha256'); let received = 0;
      const meter = new Transform({ transform(chunk, enc, cb) { received += chunk.length; hash.update(chunk); cb(null, chunk); } });
      const body = new PassThrough();
      const put = s3.send(new PutObjectCommand({ Bucket: S3_BUCKET, Key: file.object_key, Body: body, ContentLength: declared, ContentType: file.content_type }));
      try { await Promise.all([put, pipeline(req, meter, body)]); }
      catch { await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: file.object_key })).catch(()=>{}); return send(res, 502, { ok: false, error: 'Storage upload failed' }); }
      if (received !== declared) { await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: file.object_key })); return send(res, 400, { ok: false, error: 'Upload size mismatch' }); }
      const sha256 = hash.digest('hex');
      const updated = await pool.query("UPDATE host_files SET sha256=$3, status='active', upload_token_hash=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND status='pending_upload' AND upload_token_hash=$2 RETURNING id", [fileId, hashToken(capability), sha256]);
      if (!updated.rows[0]) { await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: file.object_key })); return send(res, 409, { ok: false, error: 'Upload authorization already used' }); }
      await pool.query('INSERT INTO host_file_audit_events(id,file_id,event_type,actor,request_id,detail_json) VALUES($1,$2,$3,$4,$5,$6)',
        [id('faud'), fileId, 'file.upload.finalized', 'upload-capability', crypto.randomUUID(), JSON.stringify({ size_bytes: received, sha256 })]);
      return send(res, 201, { ok: true, file_id: fileId, size_bytes: received, sha256, status: 'active' });
    } catch { return send(res, 500, { ok: false, error: 'Upload failed' }); }
  }

  if (!url.pathname.startsWith('/api/files')) return send(res, 404, { ok: false, error: 'Not found' });
  if (!READY) return send(res, 503, { ok: false, error: 'File service unavailable' });
  if (!authorized(req)) return send(res, 401, { ok: false, error: 'Unauthorized' });
  const actor = String(req.headers['x-izakhono-actor'] || 'operator').slice(0, 120);

  try {
    if (req.method === 'POST' && url.pathname === '/api/files/uploads') {
      const input = await readJson(req);
      const customerId = String(input.customer_id || '');
      const filename = safeFilename(input.filename);
      const contentType = String(input.content_type || 'application/octet-stream').slice(0, 160);
      const size = Number(input.size_bytes);
      if (!customerId || !Number.isSafeInteger(size) || size < 1 || size > MAX_FILE_BYTES) return send(res, 400, { ok: false, error: 'Invalid customer or file size' });
      const customer = await pool.query('SELECT id FROM host_customers WHERE id=$1', [customerId]);
      if (!customer.rows[0]) return send(res, 404, { ok: false, error: 'Customer unavailable' });
      const fileId = id('file');
      const objectKey = crypto.randomUUID() + '/' + crypto.randomUUID();
      const uploadToken = crypto.randomBytes(32).toString('base64url');
      const result = await pool.query(
        `INSERT INTO host_files(id,customer_id,object_key,original_filename,content_type,size_bytes,status,created_by,upload_token_hash,upload_expires_at)
         VALUES($1,$2,$3,$4,$5,$6,'pending_upload',$7,$8,CURRENT_TIMESTAMP + INTERVAL '15 minutes') RETURNING id`,
        [fileId, customerId, objectKey, filename, contentType, size, actor, hashToken(uploadToken)]
      );
      await pool.query('INSERT INTO host_file_audit_events(id,customer_id,event_type,actor,request_id,detail_json) VALUES($1,$2,$3,$4,$5,$6)',
        [id('faud'), customerId, 'file.upload.authorized', actor, crypto.randomUUID(), JSON.stringify({ file_id: fileId, size_bytes: size })]);
      return send(res, 201, { ok: true, file_id: result.rows[0].id, upload_url: PUBLIC_BASE_URL + '/api/files/' + fileId + '/content', upload_token: uploadToken, method: 'PUT', expires_in_seconds: 900 });
    }

    if (req.method === 'GET' && url.pathname === '/api/files') {
      const customerId = String(url.searchParams.get('customer_id') || '');
      if (!customerId) return send(res, 400, { ok: false, error: 'customer_id required' });
      const result = await pool.query('SELECT id,customer_id,original_filename,content_type,size_bytes,sha256,status,created_at FROM host_files WHERE customer_id=$1 AND status <> $2 ORDER BY created_at DESC LIMIT 200', [customerId, 'deleted']);
      return send(res, 200, { ok: true, files: result.rows });
    }

    const linkMatch = url.pathname.match(/^\/api\/files\/([^/]+)\/links$/);
    if (req.method === 'GET' && linkMatch) {
      const file = await pool.query("SELECT id FROM host_files WHERE id=$1 AND status='active'", [linkMatch[1]]);
      if (!file.rows[0]) return send(res, 404, { ok: false, error: 'File unavailable' });
      const links = await pool.query(`SELECT id, expires_at, max_downloads, download_count, revoked_at, created_at, last_downloaded_at,
        CASE WHEN revoked_at IS NOT NULL THEN 'revoked'
             WHEN expires_at <= CURRENT_TIMESTAMP THEN 'expired'
             WHEN download_count >= max_downloads THEN 'exhausted'
             ELSE 'active' END AS status
       FROM host_file_links WHERE file_id=$1 ORDER BY created_at DESC LIMIT 100`, [linkMatch[1]]);
      return send(res, 200, { ok: true, links: links.rows });
    }
    if (req.method === 'POST' && linkMatch) {
      const input = await readJson(req);
      const file = await pool.query("SELECT id,customer_id,status FROM host_files WHERE id=$1 AND status='active'", [linkMatch[1]]);
      if (!file.rows[0]) return send(res, 404, { ok: false, error: 'File unavailable' });
      const maxDownloads = Number(input.max_downloads ?? 1);
      const hours = Number(input.expires_in_hours ?? 24);
      if (!Number.isInteger(maxDownloads) || maxDownloads < 1 || maxDownloads > 100 || !Number.isFinite(hours) || hours <= 0 || hours > MAX_LINK_HOURS) return send(res, 400, { ok: false, error: 'Invalid link policy' });
      const token = crypto.randomBytes(32).toString('base64url');
      const linkId = id('link');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('INSERT INTO host_file_links(id,file_id,customer_id,token_hash,expires_at,max_downloads,created_by) VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP + ($5 * INTERVAL \'1 hour\'),$6,$7)',
          [linkId, file.rows[0].id, file.rows[0].customer_id, hashToken(token), hours, maxDownloads, actor]);
        await audit(client, file.rows[0].id, linkId, 'file.link.created', actor, { expires_in_hours: hours, max_downloads: maxDownloads });
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      finally { client.release(); }
      return send(res, 201, { ok: true, link_id: linkId, url: PUBLIC_BASE_URL + '/d/' + token, expires_in_hours: hours, max_downloads: maxDownloads });
    }

    const revokeMatch = url.pathname.match(/^\/api\/files\/links\/([^/]+)$/);
    if (req.method === 'DELETE' && revokeMatch) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query('UPDATE host_file_links SET revoked_at=CURRENT_TIMESTAMP, revoked_by=$2 WHERE id=$1 AND revoked_at IS NULL RETURNING id,file_id', [revokeMatch[1], actor]);
        if (!result.rows[0]) { await client.query('ROLLBACK'); return send(res, 404, { ok: false, error: 'Link unavailable' }); }
        await audit(client, result.rows[0].file_id, result.rows[0].id, 'file.link.revoked', actor);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      finally { client.release(); }
      return send(res, 200, { ok: true, revoked: true });
    }

    return send(res, 404, { ok: false, error: 'Not found' });
  } catch (error) {
    return send(res, error?.statusCode || 500, { ok: false, error: error?.statusCode ? error.message : 'File operation failed' });
  }
});
server.listen(PORT, '0.0.0.0', () => process.stdout.write('IZAKHONO FILES listening on ' + PORT + '\n'));
