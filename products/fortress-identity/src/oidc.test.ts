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

  console.log('FORTRESS OIDC protocol and cryptographic boundary tests: PASS');
}
run().catch(error=>{ console.error(error); process.exitCode=1; });
