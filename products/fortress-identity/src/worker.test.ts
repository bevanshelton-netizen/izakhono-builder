import assert from 'node:assert/strict';
import { handleFortressIdentity } from './worker';

const unusedDb = { prepare(){ throw new Error('Database must not be touched by these boundary tests'); }, batch(){ throw new Error('Database must not be touched by these boundary tests'); } } as any;
async function run(){
  const env={DB:unusedDb,FORTRESS_SESSION_HMAC_SECRET:'0123456789abcdef0123456789abcdef'};
  const health=await handleFortressIdentity(new Request('https://creator.example/api/fortress/health'),env);
  assert.equal(health.status,200);
  assert.deepEqual(await health.json(),{service:'FORTRESS Identity',status:'ready'});
  const unknown=await handleFortressIdentity(new Request('https://creator.example/api/fortress/not-a-route'),env);
  assert.equal(unknown.status,404);
  const noBootstrap=await handleFortressIdentity(new Request('https://creator.example/api/fortress/bootstrap',{method:'POST',headers:{'content-type':'application/json','x-fortress-bootstrap-secret':'not-a-secret'},body:JSON.stringify({})}),env);
  assert.equal(noBootstrap.status,403,'owner bootstrap fails closed without the out-of-band secret');
  const noSession=await handleFortressIdentity(new Request('https://creator.example/api/fortress/session'),env);
  assert.equal(noSession.status,401,'session introspection rejects requests without an access token');
  assert.deepEqual(await noSession.json(),{valid:false});
  const authorizeReturn='/oauth/authorize?client_id=client-1&redirect_uri=https%3A%2F%2Fconnecta.example%2Fv1%2Fadmin%2Fappeals%2Fauth%2Fcallback&response_type=code&state=state-123';
  const loginPage=await handleFortressIdentity(new Request('https://creator.example/fortress/login?return_to='+encodeURIComponent(authorizeReturn)),env);
  assert.equal(loginPage.status,200,'FORTRESS serves a same-origin sign-in page for validated OIDC authorization requests');
  const loginHtml=await loginPage.text();
  assert.ok(loginHtml.includes('name="password"')&&loginHtml.includes('name="return_to"'));
  assert.ok(loginPage.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
  const unsafeLoginPage=await handleFortressIdentity(new Request('https://creator.example/fortress/login?return_to='+encodeURIComponent('https://evil.example/steal')),env);
  assert.equal(unsafeLoginPage.status,400,'FORTRESS sign-in rejects external authorization return URLs');
  const mfaPage=await handleFortressIdentity(new Request('https://creator.example/fortress/mfa?purpose=challenge&return_to='+encodeURIComponent(authorizeReturn)),env);
  assert.equal(mfaPage.status,200,'FORTRESS serves the TOTP challenge screen for a validated OIDC return URL');
  assert.ok((await mfaPage.text()).includes('six-digit code'));
  const noUiOrigin=await handleFortressIdentity(new Request('https://creator.example/fortress/login',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'email=owner%40example.com&password=invalid&return_to='+encodeURIComponent(authorizeReturn)}),env);
  assert.equal(noUiOrigin.status,403,'FORTRESS sign-in form rejects missing Origin before database access');

  const noOrigin=await handleFortressIdentity(new Request('https://creator.example/api/fortress/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'owner@example.com',password:'not-a-real-password'})}),env);
  assert.equal(noOrigin.status,403,'login rejects missing/untrusted Origin before database access');
  const noCsrf=await handleFortressIdentity(new Request('https://creator.example/api/fortress/logout',{method:'POST',headers:{origin:'https://creator.example'}}),{...env,FORTRESS_ALLOWED_ORIGINS:'https://creator.example'});
  assert.equal(noCsrf.status,403,'logout requires origin and CSRF validation');

  const password='Owner-Strong-Password-2026!';
  const salt=new Uint8Array(16).fill(7);
  const passwordKey=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const passwordHashBytes=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:310000,hash:'SHA-256'},passwordKey,256));
  const encode=(bytes:Uint8Array)=>btoa(Array.from(bytes,x=>String.fromCharCode(x)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
  const ownerRow={id:'owner-1',tenant_id:'tenant-1',email:'owner@example.com',display_name:'Owner',role:'OWNER',active:1,password_hash:encode(passwordHashBytes),password_salt:encode(salt),password_iterations:310000};
  class LoginStatement {
    sql:string; values:unknown[]=[];
    constructor(sql:string){this.sql=sql;}
    bind(...values:unknown[]){this.values=values;return this;}
    async first(){
      if(this.sql.includes('RETURNING attempts'))return {attempts:1};
      if(this.sql.includes('FROM principals p JOIN credentials'))return ownerRow;
      if(this.sql.includes('SELECT p.role,EXISTS'))return {role:'OWNER',has_protected_scope:0};
      if(this.sql.includes('FROM mfa_credentials'))return null;
      return null;
    }
    async run(){return {success:true,meta:{changes:1}};}
  }
  const loginDb={prepare(sql:string){return new LoginStatement(sql);},async batch(){return [];}};
  const ownerLogin=await handleFortressIdentity(new Request('https://creator.example/api/fortress/login',{method:'POST',headers:{origin:'https://creator.example','content-type':'application/json'},body:JSON.stringify({email:'owner@example.com',password})}),{...env,DB:loginDb as any,FORTRESS_ALLOWED_ORIGINS:'https://creator.example'});
  assert.equal(ownerLogin.status,200);
  assert.deepEqual(await ownerLogin.json(),{mfa_required:false,mfa_enrollment_required:true},'privileged password authentication must stop at MFA enrollment');
  const loginCookies=ownerLogin.headers.get('set-cookie')||'';
  assert.ok(loginCookies.includes('__Host-fortress_mfa='),'password-only owner login receives only a short-lived MFA challenge cookie');
  assert.ok(!loginCookies.includes('__Host-izakhono_session='),'password-only owner login must not receive a full authenticated session');


  const noAdmin=await handleFortressIdentity(new Request('https://creator.example/api/fortress/admin/clients',{method:'POST',headers:{origin:'https://creator.example','content-type':'application/json'},body:JSON.stringify({clientName:'CONNECTA',audience:'connecta-appeals',redirectUris:['https://connecta.example/callback'],allowedScopes:['openid','connecta.appeals.read'],reason:'Reviewer client registration'})}),{...env,FORTRESS_ALLOWED_ORIGINS:'https://creator.example'});
  assert.equal(noAdmin.status,403,'client registration requires a fresh MFA-authenticated owner/admin session and CSRF validation');


  const now=Math.floor(Date.now()/1000);
  const b64url=(bytes:Uint8Array)=>btoa(Array.from(bytes,x=>String.fromCharCode(x)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
  const jwtHead=b64url(new TextEncoder().encode(JSON.stringify({alg:'HS256',typ:'JWT'})));
  const jwtBody=b64url(new TextEncoder().encode(JSON.stringify({iss:'https://fortress.izakhono.internal',aud:'izakhono-creator',sub:'owner-1',jti:'session-jti-1',iat:now,exp:now+600})));
  const signingKey=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.FORTRESS_SESSION_HMAC_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const jwtSig=b64url(new Uint8Array(await crypto.subtle.sign('HMAC',signingKey,new TextEncoder().encode(jwtHead+'.'+jwtBody))));
  const sessionToken=jwtHead+'.'+jwtBody+'.'+jwtSig;
  let sessionRow:any={id:'owner-1',tenant_id:'tenant-1',email:'owner@example.com',display_name:'Owner',role:'OWNER',active:1,mfa_verified_at:null,mfa_amr_json:'["pwd"]',has_protected_scope:0};
  const sessionDb={prepare(){return {bind(){return this;},async first(){return sessionRow;}};}};
  const passwordOnlySession=await handleFortressIdentity(new Request('https://creator.example/api/fortress/session',{headers:{authorization:'Bearer '+sessionToken}}),{...env,DB:sessionDb as any});
  assert.equal(passwordOnlySession.status,401,'legacy password-only owner sessions are rejected by live introspection');
  sessionRow={...sessionRow,mfa_verified_at:now,mfa_amr_json:'["pwd","otp"]'};
  const mfaSession=await handleFortressIdentity(new Request('https://creator.example/api/fortress/session',{headers:{authorization:'Bearer '+sessionToken}}),{...env,DB:sessionDb as any});
  assert.equal(mfaSession.status,200,'an MFA-authenticated owner session remains valid');

  console.log('FORTRESS Identity boundary tests: PASS');
}
run().catch(error=>{console.error(error);process.exitCode=1});
