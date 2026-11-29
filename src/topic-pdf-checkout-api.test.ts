import assert from 'node:assert/strict';
import { topicPdfCheckoutRoute } from './topic-pdf-checkout-api';

const url=new URL('https://guides.example.test/api/topic-pdfs/checkout');
async function main(){
  const disabled=await topicPdfCheckoutRoute(new Request(url,{method:'POST'}),{DB:{prepare(){throw new Error('DB must not be reached');}}} as any,url);
  assert.equal(disabled?.status,503);
  const enabledEnv:any={TOPIC_PDF_CHECKOUT_ENABLED:'true',DB:{prepare(sql:string){return {bind(){return this;},async first(){if(sql.includes('FROM builder_customer_sessions'))return {id:'customer_1',email:'reader@example.test',display_name:'Reader',organization:'',status:'active',session_id:'session_1'};return null;},async run(){return {success:true};}};}}};
  const catalogueUrl=new URL('https://guides.example.test/api/topic-pdfs/catalogue');
  const catalogueEnv:any={DB:{prepare(sql:string){assert.match(sql,/status='published'/);assert.match(sql,/sale_storage_key IS NOT NULL/);return {bind(){return this;},async all(){return {results:[{slug:'published-guide',title:'Published guide',language:'en',version:'1.0.0'}]};}};}}};
  const catalogue=await topicPdfCheckoutRoute(new Request(catalogueUrl,{method:'GET'}),catalogueEnv,catalogueUrl);
  assert.equal(catalogue?.status,200);
  const catalogueBody:any=await catalogue!.json();\n  assert.deepEqual(catalogueBody.items,[{slug:'published-guide',title:'Published guide',language:'en',version:'1.0.0'}]);\n  assert.deepEqual(catalogueBody.prices,{southAfrica:{amountMinor:10000,currency:'ZAR',display:'R100'},international:{amountMinor:700,currency:'USD',display:'US$7'}});
  const missingVerifier=await topicPdfCheckoutRoute(new Request(url,{method:'POST',headers:{authorization:'Bearer '+'a'.repeat(64),'content-type':'application/json','idempotency-key':'topic-pdf-order-0001'},body:JSON.stringify({publicationSlug:'household-budget-guide-1234',billingCountry:'ZA'})}),enabledEnv,url);
  assert.equal(missingVerifier?.status,503);
  assert.match(String((await missingVerifier!.json() as any).error),/independently verified/);
  console.log('Topic PDF checkout guard tests passed.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
