import test from "node:test";
import assert from "node:assert/strict";
import {readSessionToken,assertCsrf,requireAllsportPrincipal} from "./fortress.mjs";

const env={FORTRESS_IDENTITY_URL:"https://fortress.izakhono.internal",FORTRESS_TENANT_ID:"allsport-tenant-001",APP_PUBLIC_ORIGIN:"https://allsport.example",FORTRESS_AUDIENCE:"allsport-tours-api",FORTRESS_INTEGRATION_ACCEPTED:"true",FORTRESS_MFA_ENFORCED:"true"};
const subject="10000000-0000-4000-8000-000000000001";
function fakePool(roles=["OWNER"]){
  return {async query(_sql,values){
    assert.equal(values[0],subject);
    return {rowCount:1,rows:[{id:"20000000-0000-4000-8000-000000000001",fortress_subject_id:subject,display_name:"ALLSPORT Owner",email_normalized:"owner@example.invalid",status:"active",roles}]};
  }};
}
function fakeRequest(headers={}){
  return {headers:{authorization:"",cookie:"",origin:"", "x-csrf-token":"",...headers}};
}
test("session token is read from bearer or host-only FORTRESS cookie",()=>{
  assert.equal(readSessionToken(fakeRequest({authorization:"Bearer signed-session"})),"signed-session");
  assert.equal(readSessionToken(fakeRequest({cookie:"other=x; __Host-izakhono_session=signed%2Esession"})),"signed.session");
  assert.equal(readSessionToken(fakeRequest()),null);
});
test("cookie mutations require exact origin and matching CSRF token",()=>{
  const headers={cookie:"__Host-izakhono_session=signed; __Host-izakhono_csrf=12345678901234567890123456789012",origin:env.APP_PUBLIC_ORIGIN,"x-csrf-token":"12345678901234567890123456789012"};
  assert.doesNotThrow(()=>assertCsrf(fakeRequest(headers),env));
  assert.throws(()=>assertCsrf(fakeRequest({...headers,"x-csrf-token":"wrong"}),env),{code:"CSRF_REJECTED"});
  assert.throws(()=>assertCsrf(fakeRequest({...headers,origin:"https://evil.example"}),env),{code:"CSRF_REJECTED"});
});
test("trusted bearer clients do not depend on browser cookies",()=>{
  assert.doesNotThrow(()=>assertCsrf(fakeRequest({authorization:"Bearer native-token"}),env));
});
test("FORTRESS identity is introspected and mapped to explicit ALLSPORT roles",async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async(_url,options)=>{
    assert.equal(options.headers.authorization,"Bearer signed-session");
    return {ok:true,status:200,json:async()=>({valid:true,principal:{id:subject,tenantId:env.FORTRESS_TENANT_ID,role:"OWNER",email:"owner@example.invalid",displayName:"Owner"}})};
  };
  try{
    const principal=await requireAllsportPrincipal(fakeRequest({authorization:"Bearer signed-session"}),fakePool(),env);
    assert.deepEqual(principal.roles,["OWNER"]);
    assert.equal(principal.id,"20000000-0000-4000-8000-000000000001");
  }finally{globalThis.fetch=previous}
});
test("FORTRESS tenant mismatch is denied before application access",async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,status:200,json:async()=>({valid:true,principal:{id:subject,tenantId:"other-tenant",role:"OWNER"}})});
  try{
    await assert.rejects(()=>requireAllsportPrincipal(fakeRequest({authorization:"Bearer signed-session"}),fakePool(),env),{code:"TENANT_FORBIDDEN"});
  }finally{globalThis.fetch=previous}
});
test("an ALLSPORT OWNER grant cannot be backed by a weaker FORTRESS role",async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,status:200,json:async()=>({valid:true,principal:{id:subject,tenantId:env.FORTRESS_TENANT_ID,role:"ANALYST"}})});
  try{
    await assert.rejects(()=>requireAllsportPrincipal(fakeRequest({authorization:"Bearer signed-session"}),fakePool(),env),{code:"OWNER_REQUIRED"});
  }finally{globalThis.fetch=previous}
});
test("internal ALLSPORT staff roles require at least FORTRESS ANALYST",async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,status:200,json:async()=>({valid:true,principal:{id:subject,tenantId:env.FORTRESS_TENANT_ID,role:"VIEWER"}})});
  try{
    const pool={async query(){return {rowCount:1,rows:[{id:"20000000-0000-4000-8000-000000000001",display_name:"Consultant",email_normalized:"consultant@example.invalid",status:"active",roles:["TRAVEL_CONSULTANT"]}]};}};
    await assert.rejects(()=>requireAllsportPrincipal(fakeRequest({authorization:"Bearer signed-session"}),pool,env),{code:"PRIVILEGED_ROLE_REQUIRED"});
  }finally{globalThis.fetch=previous}
});
test("missing or unavailable FORTRESS identity fails closed",async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>{throw new Error("unavailable")};
  try{
    await assert.rejects(()=>requireAllsportPrincipal(fakeRequest({authorization:"Bearer signed-session"}),fakePool(),env),{code:"IDENTITY_UNAVAILABLE"});
  }finally{globalThis.fetch=previous}
});

test("FORTRESS integration remains closed until Allsport audience and MFA are explicitly accepted",async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>{throw new Error("fetch must not be reached before acceptance")};
  try{
    await assert.rejects(
      ()=>requireAllsportPrincipal(fakeRequest({authorization:"Bearer signed-session"}),fakePool(),{...env,FORTRESS_MFA_ENFORCED:"false"}),
      {code:"IDENTITY_NOT_ACCEPTED"}
    );
  }finally{globalThis.fetch=previous}
});
