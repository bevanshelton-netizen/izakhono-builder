import crypto from 'node:crypto';
export async function readJson(request, maxBytes=65536) {
  if (!String(request.headers['content-type']||'').toLowerCase().includes('application/json')) throw Object.assign(new Error('Content-Type must be application/json.'),{status:415,code:'unsupported_media_type'});
  let size=0, chunks=[];
  for await (const chunk of request) {
    size+=chunk.length;
    if (size>maxBytes) throw Object.assign(new Error('Request body too large.'),{status:413,code:'body_too_large'});
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Malformed JSON.'),{status:400,code:'invalid_json'}); }
}
export function sendJson(response,status,data,requestId) {
  response.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; frame-ancestors 'none'",'x-request-id':requestId});
  response.end(JSON.stringify(data));
}
export function createRequestId() { return crypto.randomUUID(); }
export function createRateLimiter({limit=60,windowMs=60000}={}) {
  const buckets=new Map();
  return key=>{
    const now=Date.now(), current=buckets.get(key);
    if(!current || current.resetAt<=now){buckets.set(key,{count:1,resetAt:now+windowMs});return true;}
    current.count+=1; return current.count<=limit;
  };
}
