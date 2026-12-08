import assert from 'node:assert/strict';
import { handleOidc, oidcInternals } from './oidc';

const unusedDb = { prepare(sql:string){ return { bind(){ return this; }, async first(){ return sql.includes('RETURNING attempts')?{attempts:1}:null; }, async run(){ return { success:true, meta:{changes:0} }; } }; }, async batch(){ return []; } } as any;

async function run(){
  const pair = await crypto.subtle.generateKey({ name:'RSASSA-PKCS1-v1_5', modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:'SHA-256' }, true, ['sign','verify']);
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const env = {
    DB: unusedDb,
    FORTRESS_SESSION_HMAC_SECRET:'0123456789abcdef0123456789abcdef',
    FORTRESS_OIDC_ISSUER:'https://fortress.example.test',
    FORTRESS_OIDC_KEYSET_JSON:JSON.stringify({ activeKid:'test-key-1', keys:[{kid:'test-key-1',status:'active',privateJwk,publicJwk:{...publicJwk,d:'must-not-be-published'}}] })
  };

  const discovery = await handleOidc(new Request('https://fortress.example.test/.well-known/openid-configuration'), env);
  assert.equal(discovery.status,200);
  const metadata = await discovery.json() as any;
  assert.equal(metadata.issuer,'https://fortress.example.test');
  assert.deepEqual(metadata.response_types_supported,['code']);
  assert.deepEqual(metadata.code_challenge_methods_supported,['S256']);
  assert.deepEqual(metadata.id_token_signing_alg_values_supported,['RS256']);
  assert.ok(!metadata.grant_types_supported.includes('implicit'));

  const jwks = await handleOidc(new Request('https://fortress.example.test/.well-known/jwks.json'), env);
  assert.equal(jwks.status,200);
  const published = await jwks.json() as any;
  assert.equal(published.keys.length,1);
  assert.equal(published.keys[0].kid,'test-key-1');
  assert.equal(published.keys[0].alg,'RS256');
  assert.equal(published.keys[0].d,undefined,'private RSA material must never be published');

  const now = Math.floor(Date.now()/1000);
  const token = await (oidcInternals as any).signJwt(env,{iss:env.FORTRESS_OIDC_ISSUER,sub:'principal-1',aud:'connecta-appeals',iat:now,exp:now+300,jti:'jti-1'});
  assert.ok(await oidcInternals.verifyJwt(env,token,'connecta-appeals'));
  assert.equal(await oidcInternals.verifyJwt(env,token,'wrong-audience'),null,'wrong audience is rejected');
  const badAlg = token.replace(/^./,'x');
  assert.equal(await oidcInternals.verifyJwt(env,badAlg,'connecta-appeals'),null);


  const activeGrants=new Set<string>();
  const grantDb={prepare(){let args:unknown[]=[];return {bind(...values:unknown[]){args=values;return this;},async first(){return activeGrants.has(String(args[2]))?{id:'active-grant'}:null;}};}};
  assert.equal(await oidcInternals.hasScopeGrants({DB:grantDb} as any,'connecta-client','principal-1',['openid','profile']),true,'standard identity scopes do not require reviewer grants');
  assert.equal(await oidcInternals.hasScopeGrants({DB:grantDb} as any,'connecta-client','principal-1',['openid','connecta.appeals.decide']),false,'protected scopes fail closed without an explicit principal grant');
  activeGrants.add('connecta.appeals.decide');
  assert.equal(await oidcInternals.hasScopeGrants({DB:grantDb} as any,'connecta-client','principal-1',['openid','connecta.appeals.decide']),true);
  activeGrants.delete('connecta.appeals.decide');
  assert.equal(await oidcInternals.hasScopeGrants({DB:grantDb} as any,'connecta-client','principal-1',['openid','connecta.appeals.decide']),false,'revoked scope grants immediately stop authorizing userinfo');

  const noKeys = await handleOidc(new Request('https://fortress.example.test/.well-known/openid-configuration'),{...env,FORTRESS_OIDC_KEYSET_JSON:undefined});
  assert.equal(noKeys.status,503,'provider must fail closed without managed signing keys');

  const noParams = await handleOidc(new Request('https://fortress.example.test/oauth/authorize'),env);
  assert.equal(noParams.status,400,'authorization request requires state, nonce and S256 PKCE');
  const noBearer = await handleOidc(new Request('https://fortress.example.test/oauth/userinfo'),env);
  assert.equal(noBearer.status,401);
  const noClient = await handleOidc(new Request('https://fortress.example.test/oauth/token',{method:'POST',body:'grant_type=authorization_code'}),env);
  assert.equal(noClient.status,401);
  const noRevokeClient = await handleOidc(new Request('https://fortress.example.test/oauth/revoke',{method:'POST',body:'token=bad'}),env);
  assert.equal(noRevokeClient.status,401);

  // End-to-end Authorization Code + PKCE, token, userinfo, revocation and replay test using a stateful D1 test double.
  const clientSecret=oidcInternals.b64u(crypto.getRandomValues(new Uint8Array(32)));
  const client={client_id:'connecta-test',client_name:'CONNECTA test',client_secret_hash:await oidcInternals.sha256(clientSecret),audience:'connecta-appeals-test',redirect_uris_json:JSON.stringify(['https://connecta.example/callback']),allowed_scopes_json:JSON.stringify(['openid','profile','email','connecta.appeals.read']),require_mfa:1,enabled:1};
  const verifier=oidcInternals.b64u(crypto.getRandomValues(new Uint8Array(32))),challenge=await oidcInternals.sha256(verifier),flowNow=Math.floor(Date.now()/1000);
  const principal={id:'principal-flow',tenant_id:'tenant-flow',email:'reviewer@example.test',display_name:'Reviewer',role:'ANALYST',active:1};
  let codeRow:any=null,accessRow:any=null;
  const sessionRow={...principal,mfa_verified_at:flowNow,mfa_amr_json:'[\"pwd\",\"otp\"]'};
  class FlowStatement { sql:string; args:unknown[]=[]; constructor(sql:string){this.sql=sql;} bind(...args:unknown[]){this.args=args;return this;} async first(){
    if(this.sql.includes('RETURNING attempts'))return {attempts:1};
    if(this.sql.includes('FROM oauth_clients'))return this.args[0]===client.client_id?client:null;
    if(this.sql.includes('FROM oauth_principal_scopes'))return {id:'scope-grant-read'};
    if(this.sql.includes('FROM refresh_sessions s JOIN principals p'))return sessionRow;
    if(this.sql.includes('FROM oauth_authorization_codes'))return codeRow&&codeRow.code_hash===this.args[0]&&codeRow.client_id===this.args[1]&&!codeRow.consumed_at&&codeRow.expires_at>Number(this.args[2])?codeRow:null;
    if(this.sql.includes('FROM principals WHERE id'))return this.args[0]===principal.id?principal:null;
    if(this.sql.includes('FROM oauth_access_sessions s JOIN principals p'))return accessRow&&accessRow.jti===this.args[0]&&accessRow.client_id===this.args[1]&&accessRow.id===this.args[2]&&!accessRow.revoked_at&&accessRow.expires_at>Number(this.args[3])?accessRow:null;
    return null;
  } async run(){
    if(this.sql.includes('INSERT INTO oauth_authorization_codes')){const a=this.args;codeRow={id:a[0],code_hash:a[1],client_id:a[2],principal_id:a[3],redirect_uri:a[4],nonce:a[5],code_challenge:a[6],scopes_json:a[7],auth_time:a[8],acr:a[9],amr_json:a[10],expires_at:a[11],created_at:a[12],consumed_at:null};return {success:true,meta:{changes:1}};}
    if(this.sql.includes('UPDATE oauth_authorization_codes')){if(codeRow&&codeRow.id===this.args[1]&&!codeRow.consumed_at&&codeRow.expires_at>this.args[2]){codeRow.consumed_at=this.args[0];return {success:true,meta:{changes:1}};}return {success:true,meta:{changes:0}};}
    if(this.sql.includes('INSERT INTO oauth_access_sessions')){const a=this.args;accessRow={jti:a[0],client_id:a[1],id:a[2],email:principal.email,display_name:principal.display_name,active:1,scopes_json:a[3],expires_at:a[4],created_at:a[5],revoked_at:null};return {success:true,meta:{changes:1}};}
    if(this.sql.includes('UPDATE oauth_access_sessions SET revoked_at')){if(accessRow&&accessRow.jti===this.args[1]&&accessRow.client_id===this.args[2]&&!accessRow.revoked_at){accessRow.revoked_at=this.args[0];return {success:true,meta:{changes:1}};}return {success:true,meta:{changes:0}};}
    return {success:true,meta:{changes:1}};
  }}
  const flowDb={prepare(sql:string){return new FlowStatement(sql);},async batch(){return [];} };
  const flowEnv={...env,DB:flowDb as any,FORTRESS_SESSION_HMAC_SECRET:'0123456789abcdef0123456789abcdef'};
  const loginRequiredUrl=new URL('https://fortress.example.test/oauth/authorize');
  for(const [k,v] of Object.entries({client_id:client.client_id,redirect_uri:'https://connecta.example/callback',response_type:'code',scope:'openid profile email connecta.appeals.read',state:'state-login-required',nonce:'nonce-login-required',code_challenge:'A'.repeat(43),code_challenge_method:'S256'}))loginRequiredUrl.searchParams.set(k,v);
  const loginRequired=await handleOidc(new Request(loginRequiredUrl.toString()),flowEnv as any);
  assert.equal(loginRequired.status,302,'OIDC authorization redirects unauthenticated users to FORTRESS sign-in');
  const loginLocation=new URL(loginRequired.headers.get('location')||'/',loginRequiredUrl);
  assert.equal(loginLocation.pathname,'/fortress/login');
  assert.equal(loginLocation.searchParams.get('return_to'),loginRequiredUrl.pathname+loginRequiredUrl.search);

  const sessionHead=oidcInternals.b64u(new TextEncoder().encode(JSON.stringify({alg:'HS256',typ:'JWT'})));
  const sessionBody=oidcInternals.b64u(new TextEncoder().encode(JSON.stringify({iss:'https://fortress.izakhono.internal',aud:'izakhono-creator',sub:principal.id,jti:'flow-session-jti',iat:flowNow,exp:flowNow+600})));
  const sessionHmac=await crypto.subtle.importKey('raw',new TextEncoder().encode(flowEnv.FORTRESS_SESSION_HMAC_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sessionSignature=oidcInternals.b64u(new Uint8Array(await crypto.subtle.sign('HMAC',sessionHmac,new TextEncoder().encode(sessionHead+'.'+sessionBody))));
  const flowSession=sessionHead+'.'+sessionBody+'.'+sessionSignature;
  const authorizeUrl=new URL('https://fortress.example.test/oauth/authorize');
  for(const [k,v] of Object.entries({client_id:client.client_id,redirect_uri:'https://connecta.example/callback',response_type:'code',scope:'openid profile email connecta.appeals.read',state:'state-flow-1',nonce:'nonce-flow-1',code_challenge:challenge,code_challenge_method:'S256'}))authorizeUrl.searchParams.set(k,v);
  const authorization=await handleOidc(new Request(authorizeUrl.toString(),{headers:{cookie:'__Host-izakhono_session='+flowSession}}),flowEnv as any);
  assert.equal(authorization.status,302,'valid authenticated MFA session receives an authorization code');
  const callback=new URL(authorization.headers.get('location')!);
  assert.equal(callback.searchParams.get('state'),'state-flow-1');
  const authorizationCode=callback.searchParams.get('code')!;
  const basic='Basic '+btoa(client.client_id+':'+clientSecret);
  const tokenResponse=await handleOidc(new Request('https://fortress.example.test/oauth/token',{method:'POST',headers:{authorization:basic,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:authorizationCode,redirect_uri:'https://connecta.example/callback',code_verifier:verifier}).toString()}),flowEnv as any);
  assert.equal(tokenResponse.status,200,'valid PKCE verifier exchanges a code exactly once');
  const tokenBody=await tokenResponse.json() as any;
  assert.ok(await oidcInternals.verifyJwt(flowEnv as any,tokenBody.access_token,client.audience));
  assert.ok(await oidcInternals.verifyJwt(flowEnv as any,tokenBody.id_token,client.client_id));
  const userinfo=await handleOidc(new Request('https://fortress.example.test/oauth/userinfo',{headers:{authorization:'Bearer '+tokenBody.access_token}}),flowEnv as any);
  assert.equal(userinfo.status,200);
  assert.deepEqual(await userinfo.json(),{sub:principal.id,name:principal.display_name,email:principal.email});
  const replay=await handleOidc(new Request('https://fortress.example.test/oauth/token',{method:'POST',headers:{authorization:basic,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:authorizationCode,redirect_uri:'https://connecta.example/callback',code_verifier:verifier}).toString()}),flowEnv as any);
  assert.equal(replay.status,400,'authorization code replay is rejected');
  const revoke=await handleOidc(new Request('https://fortress.example.test/oauth/revoke',{method:'POST',headers:{authorization:basic,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:tokenBody.access_token}).toString()}),flowEnv as any);
  assert.equal(revoke.status,200);
  const afterRevoke=await handleOidc(new Request('https://fortress.example.test/oauth/userinfo',{headers:{authorization:'Bearer '+tokenBody.access_token}}),flowEnv as any);
  assert.equal(afterRevoke.status,401,'revoked access sessions fail live userinfo validation');

  console.log('FORTRESS OIDC protocol and cryptographic boundary tests: PASS');
}
run().catch(error=>{ console.error(error); process.exitCode=1; });
