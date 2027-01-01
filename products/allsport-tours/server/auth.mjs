import crypto from 'node:crypto';

function decodePart(value) {
  return Buffer.from(value, 'base64url').toString('utf8');
}
export function verifyBearer(request, {publicKey, issuer, audience, nowSeconds=Math.floor(Date.now()/1000)}) {
  const header=request.headers.authorization || '';
  const match=header.match(/^Bearer ([A-Za-z0-9_.-]+)$/);
  if (!match || !publicKey || !issuer || !audience) throw Object.assign(new Error('Authentication required.'),{status:401,code:'unauthorized'});
  const [encodedHeader,encodedPayload,signature]=match[1].split('.');
  if (!encodedHeader || !encodedPayload || !signature) throw Object.assign(new Error('Invalid token.'),{status:401,code:'invalid_token'});
  let h,p;
  try { h=JSON.parse(decodePart(encodedHeader)); p=JSON.parse(decodePart(encodedPayload)); }
  catch { throw Object.assign(new Error('Invalid token.'),{status:401,code:'invalid_token'}); }
  if (h.alg!=='RS256' || h.typ!=='JWT') throw Object.assign(new Error('Unsupported token.'),{status:401,code:'invalid_token'});
  const signed=encodedHeader+'.'+encodedPayload;
  const ok=crypto.verify('RSA-SHA256',Buffer.from(signed),publicKey,Buffer.from(signature,'base64url'));
  if (!ok || p.iss!==issuer || !(p.aud===audience || (Array.isArray(p.aud)&&p.aud.includes(audience))) || !p.sub || !p.tenant_id || !p.role || !Number.isFinite(p.exp) || p.exp<=nowSeconds || (p.nbf && p.nbf>nowSeconds)) {
    throw Object.assign(new Error('Invalid or expired token.'),{status:401,code:'invalid_token'});
  }
  return {subject:p.sub,tenantId:p.tenant_id,role:p.role,expiresAt:p.exp};
}
export function requireRole(user, roles) {
  if (!user || !roles.includes(user.role)) throw Object.assign(new Error('Insufficient permission.'),{status:403,code:'forbidden'});
}
