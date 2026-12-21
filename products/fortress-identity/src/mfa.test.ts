import assert from 'node:assert/strict';
import { mfaInternals } from './worker';

const enc = new TextEncoder();
const toB64Url = (bytes:Uint8Array) => btoa(Array.from(bytes,x=>String.fromCharCode(x)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');

async function run(){
  const secret=enc.encode('12345678901234567890');
  assert.equal(mfaInternals.base32Encode(secret),'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(mfaInternals.base32Decode(mfaInternals.base32Encode(secret)),secret);
  assert.equal(await mfaInternals.totpAt(secret,1),'287082','RFC 6238 SHA-1 test vector at Unix time 59 seconds');

  const currentStep=Math.floor(Date.now()/30000);
  const currentCode=await mfaInternals.totpAt(secret,currentStep);
  assert.equal(await mfaInternals.verifyTotp(secret,currentCode,currentStep-1),currentStep);
  assert.equal(await mfaInternals.verifyTotp(secret,currentCode,currentStep),null,'a TOTP time step cannot be replayed');

  const key=new Uint8Array(32).fill(19), env={FORTRESS_MFA_ENCRYPTION_KEY:toB64Url(key)} as any;
  const sample=crypto.getRandomValues(new Uint8Array(20));
  const encrypted=await mfaInternals.encryptMfaSecret(sample,env,'principal-1');
  assert.notEqual(encrypted,toB64Url(sample),'TOTP seed is encrypted at rest');
  assert.deepEqual(await mfaInternals.decryptMfaSecret(encrypted,env,'principal-1','v1'),sample);
  await assert.rejects(()=>mfaInternals.decryptMfaSecret(encrypted,{FORTRESS_MFA_ENCRYPTION_KEY:toB64Url(new Uint8Array(32).fill(20))} as any,'principal-1','v1'));
  await assert.rejects(()=>mfaInternals.decryptMfaSecret(encrypted,env,'different-principal','v1'),'MFA ciphertext must be bound to its owner principal');

  console.log('FORTRESS MFA TOTP, replay and encryption tests: PASS');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
