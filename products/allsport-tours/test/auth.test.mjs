import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {verifyBearer,requireRole} from '../server/auth.mjs';

const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
function token(claims){
 const h=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url');
 const p=Buffer.from(JSON.stringify(claims)).toString('base64url');
 const signed=h+'.'+p;
 return signed+'.'+crypto.sign('RSA-SHA256',Buffer.from(signed),keys.privateKey).toString('base64url');
}
test('JWT verification checks signature, issuer, audience and expiry',()=>{
 const claims={sub:'identity-123',tenant_id:'tenant-123',role:'OWNER',iss:'izakhono-auth',aud:'allsport-tours',exp:Math.floor(Date.now()/1000)+60};
 const req={headers:{authorization:'Bearer '+token(claims)}};
 const user=verifyBearer(req,{publicKey:keys.publicKey,issuer:'izakhono-auth',audience:'allsport-tours'});
 assert.equal(user.subject,'identity-123');assert.equal(user.role,'OWNER');
 assert.throws(()=>verifyBearer(req,{publicKey:keys.publicKey,issuer:'wrong',audience:'allsport-tours'}),e=>e.status===401);
});
test('JWT verification rejects expired and tampered tokens',()=>{
 const claims={sub:'identity-123',tenant_id:'tenant-123',role:'OWNER',iss:'izakhono-auth',aud:'allsport-tours',exp:1};
 const expired={headers:{authorization:'Bearer '+token(claims)}};
 assert.throws(()=>verifyBearer(expired,{publicKey:keys.publicKey,issuer:'izakhono-auth',audience:'allsport-tours'}),e=>e.status===401);
 const valid={...claims,exp:Math.floor(Date.now()/1000)+60};
 const [header,payload,signature]=token(valid).split('.');\n const tamperedSignature=(signature[0]==='A'?'B':'A')+signature.slice(1);\n const raw=[header,payload,tamperedSignature].join('.');
 assert.throws(()=>verifyBearer({headers:{authorization:'Bearer '+raw}},{publicKey:keys.publicKey,issuer:'izakhono-auth',audience:'allsport-tours'}),e=>e.status===401);
});
test('role guard denies unauthorized staff roles',()=>{
 assert.throws(()=>requireRole({role:'SALES'},['OWNER','ADMIN']),e=>e.status===403);
});
