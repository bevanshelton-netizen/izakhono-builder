function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function rfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    '%' + character.charCodeAt(0).toString(16).toUpperCase());
}

function canonicalPath(endpointPath, bucket, key) {
  const prefix = endpointPath.split('/').filter(Boolean).map(rfc3986);
  const objectPath = [rfc3986(bucket), ...key.split('/').map(rfc3986)];
  return '/' + [...prefix, ...objectPath].join('/');
}

function canonicalQuery(entries) {
  return entries
    .map(([key, value]) => [rfc3986(key), rfc3986(String(value))])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([key, value]) => key + '=' + value)
    .join('&');
}

async function sha256Hex(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

async function hmac(key, value) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(value)));
}

async function signingKey(secret, dateStamp, region) {
  const dateKey = await hmac(new TextEncoder().encode('AWS4' + secret), dateStamp);
  const regionKey = await hmac(dateKey, region);
  const serviceKey = await hmac(regionKey, 's3');
  return hmac(serviceKey, 'aws4_request');
}

function awsDate(date) {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, '');
}

function safeObjectKey(key) {
  return typeof key === 'string'
    && key.startsWith('edu-build/')
    && !key.includes('\\')
    && !/[\u0000-\u001f]/.test(key)
    && key.split('/').every((part) => part && part !== '.' && part !== '..');
}

/**
 * Native-fetch S3 SigV4 adapter for IZAKHONO-owned MinIO.
 * The bucket must be provisioned with a private policy; this adapter refuses
 * to run unless the trusted provisioner marks privateBucket=true.
 */
export class IzakhonoPrivateMinioStore {
  constructor({
    endpoint,
    bucket,
    region = 'us-east-1',
    accessKeyId,
    secretAccessKey,
    privateBucket = false,
    serverSideEncryption = true,
    fetcher = fetch,
    clock = () => new Date(),
  }) {
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !privateBucket) {
      throw new TypeError('Private MinIO endpoint, bucket, credentials and verified private-bucket policy are required.');
    }
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname))) {
      throw new TypeError('MinIO credentials require HTTPS except for loopback development.');
    }
    this.endpoint = url;
    this.bucket = bucket;
    this.region = region;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.serverSideEncryption = serverSideEncryption;
    this.fetcher = fetcher;
    this.clock = clock;
  }

  objectUrl(key) {
    if (!safeObjectKey(key)) throw new TypeError('Private object key is invalid.');
    const url = new URL(this.endpoint.origin);
    url.pathname = canonicalPath(this.endpoint.pathname, this.bucket, key);
    return url;
  }

  async signRequest({ method, url, headers, payloadHash, date }) {
    const amz = awsDate(date);
    const dateStamp = amz.slice(0, 8);
    const requestHeaders = { ...headers, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amz };
    const canonicalHeaderValues = { ...requestHeaders, host: url.host };
    const names = Object.keys(canonicalHeaderValues).map((name) => name.toLowerCase()).sort();
    const canonicalHeaders = names.map((name) => name + ':' + String(canonicalHeaderValues[name]).trim().replace(/\\s+/g, ' ') + '\\n').join('');
    const signedHeaders = names.join(';');
    const canonicalRequest = method + '\\n' + url.pathname + '\\n\\n'
      + canonicalHeaders + signedHeaders + '\\n' + payloadHash;
    const scope = dateStamp + '/' + this.region + '/s3/aws4_request';
    const stringToSign = 'AWS4-HMAC-SHA256\n' + amz + '\n' + scope + '\n' + await sha256Hex(canonicalRequest);
    const key = await signingKey(this.secretAccessKey, dateStamp, this.region);
    const signature = hex(await hmac(key, stringToSign));
    const authorization = 'AWS4-HMAC-SHA256 Credential=' + this.accessKeyId + '/' + scope
      + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;
    return { ...requestHeaders, authorization };
  }

  async putPrivate({ key, bytes, mediaType, sha256, metadata = {} }) {
    if (!(bytes instanceof Uint8Array) || !bytes.byteLength) throw new TypeError('A non-empty byte array is required.');
    if (await sha256Hex(bytes) !== sha256) throw new TypeError('Object checksum does not match the supplied SHA-256.');
    const url = this.objectUrl(key);
    const headers = {
      'content-type': mediaType,
      'x-amz-meta-tenant-id': String(metadata.tenantId || ''),
      'x-amz-meta-document-type': String(metadata.documentType || ''),
      ...(this.serverSideEncryption ? { 'x-amz-server-side-encryption': 'AES256' } : {}),
    };
    const signed = await this.signRequest({
      method: 'PUT', url, headers, payloadHash: sha256, date: this.clock(),
    });
    const requestHeaders = new Headers(signed);
    const response = await this.fetcher(url.toString(), {
      method: 'PUT',
      headers: requestHeaders,
      body: bytes,
      redirect: 'error',
    });
    if (!response.ok) throw new Error('IZAKHONO private object storage rejected the upload (' + response.status + ').');
    return { stored: true, checksum: sha256 };
  }

  async createPrivateReadUrl({ key, expiresInSeconds = 60 }) {
    if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 15 || expiresInSeconds > 300) {
      throw new TypeError('Private read URL expiry must be between 15 and 300 seconds.');
    }
    const url = this.objectUrl(key);
    const date = this.clock();
    const amz = awsDate(date);
    const dateStamp = amz.slice(0, 8);
    const scope = dateStamp + '/' + this.region + '/s3/aws4_request';
    const entries = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', this.accessKeyId + '/' + scope],
      ['X-Amz-Date', amz],
      ['X-Amz-Expires', String(expiresInSeconds)],
      ['X-Amz-SignedHeaders', 'host'],
    ];
    const query = canonicalQuery(entries);
    const canonicalRequest = 'GET\n' + url.pathname + '\n' + query + '\nhost:' + url.host + '\nhost\nUNSIGNED-PAYLOAD';
    const stringToSign = 'AWS4-HMAC-SHA256\n' + amz + '\n' + scope + '\n' + await sha256Hex(canonicalRequest);
    const keyBytes = await signingKey(this.secretAccessKey, dateStamp, this.region);
    const signature = hex(await hmac(keyBytes, stringToSign));
    const expiresAt = new Date(date.getTime() + expiresInSeconds * 1000).toISOString();
    return { url: url.toString() + '?' + query + '&X-Amz-Signature=' + signature, expiresAt };
  }

  async deletePrivate({ key }) {
    const url = this.objectUrl(key);
    const emptyHash = await sha256Hex(new Uint8Array());
    const signed = await this.signRequest({
      method: 'DELETE', url, headers: {}, payloadHash: emptyHash, date: this.clock(),
    });
    const response = await this.fetcher(url.toString(), {
      method: 'DELETE',
      headers: new Headers(signed),
      redirect: 'error',
    });
    if (!response.ok && response.status !== 404) {
      throw new Error('IZAKHONO private object storage rejected deletion (' + response.status + ').');
    }
    return { deleted: true };
  }
}

export { safeObjectKey };
