import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {readJson,createRateLimiter} from '../server/http.mjs';

test('JSON reader accepts valid JSON and rejects invalid content type',async()=>{
 const req=Readable.from([Buffer.from('{"name":"A"}')]);req.headers={'content-type':'application/json'};
 assert.deepEqual(await readJson(req),{name:'A'});
 const bad=Readable.from(['{}']);bad.headers={'content-type':'text/plain'};
 await assert.rejects(()=>readJson(bad),e=>e.status===415);
});
test('JSON reader enforces body size and malformed JSON',async()=>{
 const big=Readable.from(['{"value":"123456789"}']);big.headers={'content-type':'application/json'};
 await assert.rejects(()=>readJson(big,5),e=>e.status===413);
 const malformed=Readable.from(['{']);malformed.headers={'content-type':'application/json'};
 await assert.rejects(()=>readJson(malformed),e=>e.status===400);
});
test('rate limiter blocks after configured threshold',()=>{
 const limit=createRateLimiter({limit:2,windowMs:10000});
 assert.equal(limit('client-a'),true);assert.equal(limit('client-a'),true);assert.equal(limit('client-a'),false);
 assert.equal(limit('client-b'),true);
});
