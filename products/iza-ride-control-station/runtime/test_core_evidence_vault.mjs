import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { createCoreEvidenceVault } from './core-evidence-vault.mjs'

const projectKey='project-key-that-is-long-enough'
const encryptionKey=randomBytes(32).toString('base64url')
const scanAttestationSecret='scanner-secret-value-that-is-at-least-32-bytes'
const pdf=Buffer.from('%PDF-1.7\nprivate evidence fixture\n%%EOF')
const scope={entity_id:'entity-iza-ride',provider_id:'provider-0001',subject_ref:'driver-0001',evidence_type:'driving_licence',content_type:'application/pdf'}

function fakeCore(){
 const objects=new Map(), calls=[]
 const fetchImpl=async(url,options={})=>{
  calls.push({url,options})
  if(url.endsWith('/signin')) return new Response(JSON.stringify({access_token:'access-1',refresh_token:'refresh-1',expires_in:900}),{status:200})
  const path=new URL(url).pathname
  if(options.method==='PUT'){objects.set(path,Buffer.from(options.body));return new Response('{}',{status:201})}
  if(options.method==='GET'){const b=objects.get(path);return b?new Response(b,{status:200}):new Response('{}',{status:404})}
  if(options.method==='DELETE'){const ok=objects.delete(path);return new Response('{}',{status:ok?200:404})}
  return new Response('{}',{status:404})
 }
 return {objects,calls,fetchImpl}
}
function attestation(receipt){
 const scanned_at=new Date().toISOString(), status='CLEAN'
 const message=[receipt.vault_ref,receipt.sha256,status,scanned_at].join('|')
 return {vault_ref:receipt.vault_ref,sha256:receipt.sha256,status,scanned_at,signature:createHmac('sha256',scanAttestationSecret).update(message).digest('hex')}
}
function vault(fake, scanEvidence){return createCoreEvidenceVault({baseUrl:'https://core.izakhono.internal',project:'iza-ride',projectKey,serviceEmail:'vault@iza-ride.internal',servicePassword:'not-a-real-password',encryptionKey,scanAttestationSecret,scanEvidence,fetchImpl:fake.fetchImpl})}

test('encrypts evidence before storing in IZAKHONO Core and decrypts with matching scope',async()=>{
 const fake=fakeCore(),v=vault(fake),receipt=await v.putEvidence({...scope,bytes:pdf})
 assert.equal(receipt.encrypted,true);assert.equal(receipt.scan_status,'PENDING')
 const stored=[...fake.objects.values()][0]
 assert.notDeepEqual(stored,pdf);assert.equal(stored.includes(Buffer.from('private evidence fixture')),false)
 const restored=await v.getEvidence({...scope,vault_ref:receipt.vault_ref,sha256:receipt.sha256,scan_attestation:attestation(receipt)})
 assert.deepEqual(restored.bytes,pdf);assert.equal(restored.sha256,receipt.sha256)
 assert.equal(fake.calls[0].url,'https://core.izakhono.internal/v1/auth/iza-ride/signin')
 assert.equal(fake.calls[1].options.headers.authorization,'Bearer access-1')
})

test('uses a preallocated UUID so NAV can register the evidence reference before upload',async()=>{
 const fake=fakeCore(),v=vault(fake)
 const vault_ref='123e4567-e89b-42d3-a456-426614174000'
 const receipt=await v.putEvidence({...scope,vault_ref,bytes:pdf})
 assert.equal(receipt.vault_ref,vault_ref)
 assert.equal(fake.objects.size,1)
 await assert.rejects(v.putEvidence({...scope,vault_ref:'not-a-uuid',bytes:pdf}),/valid UUID/)
})

test('authenticated encryption prevents cross-entity, provider and subject reuse',async()=>{
 const v=vault(fakeCore()),receipt=await v.putEvidence({...scope,bytes:pdf})
 await assert.rejects(v.getEvidence({...scope,entity_id:'entity-another',vault_ref:receipt.vault_ref,sha256:receipt.sha256,scan_attestation:attestation(receipt)}))
 await assert.rejects(v.getEvidence({...scope,provider_id:'provider-9999',vault_ref:receipt.vault_ref,sha256:receipt.sha256,scan_attestation:attestation(receipt)}))
 await assert.rejects(v.getEvidence({...scope,subject_ref:'driver-9999',vault_ref:receipt.vault_ref,sha256:receipt.sha256,scan_attestation:attestation(receipt)}))
})

test('rejects unsupported media and content-signature mismatch',async()=>{
 const v=vault(fakeCore())
 await assert.rejects(v.putEvidence({...scope,content_type:'image/svg+xml',bytes:pdf}))
 await assert.rejects(v.putEvidence({...scope,content_type:'image/png',bytes:pdf}))
})

test('rejects empty and oversized evidence',async()=>{
 const v=vault(fakeCore())
 await assert.rejects(v.putEvidence({...scope,bytes:Buffer.alloc(0)}))
 await assert.rejects(v.putEvidence({...scope,bytes:Buffer.alloc(8*1024*1024+1,1)}))
})

test('requires HTTPS outside localhost and a 32-byte encryption key',()=>{
 assert.throws(()=>createCoreEvidenceVault({baseUrl:'http://core.example',projectKey,serviceEmail:'vault@example.test',servicePassword:'not-a-real-password',encryptionKey,scanAttestationSecret,fetchImpl:async()=>new Response()}),/HTTPS/)
 assert.throws(()=>createCoreEvidenceVault({baseUrl:'https://core.example',projectKey,serviceEmail:'vault@example.test',servicePassword:'not-a-real-password',encryptionKey:'short',scanAttestationSecret,fetchImpl:async()=>new Response()}),/32-byte/)
})


test('runs an injected malware scanner before encryption and returns its signed clearance',async()=>{
 const fake=fakeCore()
 const scanner=async input=>{
  assert.deepEqual(input.bytes,pdf)
  const scanned_at=new Date().toISOString(),status='CLEAN'
  const message=[input.vault_ref,input.sha256,status,scanned_at].join('|')
  return {vault_ref:input.vault_ref,sha256:input.sha256,status,scanned_at,
    signature:createHmac('sha256',scanAttestationSecret).update(message).digest('hex')}
 }
 const receipt=await vault(fake,scanner).putEvidence({...scope,bytes:pdf})
 assert.equal(receipt.scan_status,'CLEAN')
 assert.equal(receipt.scan_attestation.status,'CLEAN')
 const stored=[...fake.objects.values()][0]
 assert.equal(stored.includes(Buffer.from('private evidence fixture')),false)
})

test('does not upload when configured scanner returns no valid clean attestation',async()=>{
 const fake=fakeCore()
 const scanner=async input=>({vault_ref:input.vault_ref,sha256:input.sha256,status:'INFECTED',
   scanned_at:new Date().toISOString(),signature:'0'.repeat(64)})
 await assert.rejects(vault(fake,scanner).putEvidence({...scope,bytes:pdf}),/attestation/)
 assert.equal(fake.objects.size,0)
})

test('refuses evidence reads without a valid scanner attestation',async()=>{
 const v=vault(fakeCore()),receipt=await v.putEvidence({...scope,bytes:pdf})
 await assert.rejects(v.getEvidence({...scope,vault_ref:receipt.vault_ref,sha256:receipt.sha256}),/attestation/)
 const forged=attestation(receipt);forged.sha256='0'.repeat(64)
 await assert.rejects(v.getEvidence({...scope,vault_ref:receipt.vault_ref,sha256:receipt.sha256,scan_attestation:forged}),/attestation/)
})

test('deletes only the opaque vault object',async()=>{
 const fake=fakeCore(),v=vault(fake),receipt=await v.putEvidence({...scope,bytes:pdf})
 assert.equal((await v.deleteEvidence({...scope,vault_ref:receipt.vault_ref})).deleted,true)
 assert.equal(fake.objects.size,0)
})
