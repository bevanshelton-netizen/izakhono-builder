import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createValkeyCache } from './valkey-cache.mjs';

function readCommand(buffer) {
  let cursor = 0;
  const readLine = () => {
    const end = buffer.indexOf('\r\n', cursor);
    if (end < 0) return null;
    const value = buffer.toString('utf8', cursor, end);
    cursor = end + 2;
    return value;
  };
  const header = readLine();
  if (header === null || !/^\*\d+$/.test(header)) return null;
  const count = Number(header.slice(1));
  const args = [];
  for (let i = 0; i < count; i++) {
    const lengthLine = readLine();
    if (lengthLine === null || !/^\$\d+$/.test(lengthLine)) return null;
    const length = Number(lengthLine.slice(1));
    if (buffer.length < cursor + length + 2) return null;
    if (buffer.toString('utf8', cursor + length, cursor + length + 2) !== '\r\n') return null;
    args.push(buffer.toString('utf8', cursor, cursor + length));
    cursor += length + 2;
  }
  return { args, bytes: cursor };
}
test('Valkey adapter authenticates, stores, reads, scans and deletes cache entries',async t=>{
  const values=new Map(),commands=[];
  const server=net.createServer(socket=>{
    let input=Buffer.alloc(0);
    socket.on('data',chunk=>{
      input=Buffer.concat([input,chunk]);
      while(true){
        const parsed=readCommand(input);if(!parsed)break;
        input=input.subarray(parsed.bytes);
        const [command,...args]=parsed.args;commands.push(command);
        if(command==='AUTH'||command==='SELECT'){socket.write('+OK\r\n');continue;}
        if(command==='SETEX'){values.set(args[0],args[2]);socket.write('+OK\r\n');continue;}
        if(command==='GET'){const value=values.get(args[0]);socket.write(value===undefined?'$-1\r\n':'$'+Buffer.byteLength(value)+'\r\n'+value+'\r\n');continue;}
        if(command==='SCAN'){
          const pattern=args[2]||'*', prefix=pattern.endsWith('*')?pattern.slice(0,-1):pattern;
          const keys=[...values.keys()].filter(key=>key.startsWith(prefix));
          socket.write('*2\r\n$1\r\n0\r\n*'+keys.length+'\r\n'+keys.map(key=>'$'+Buffer.byteLength(key)+'\r\n'+key+'\r\n').join(''));
          continue;
        }
        if(command==='DEL'){let n=0;for(const key of args){if(values.delete(key))n++;}socket.write(':'+n+'\r\n');continue;}
        socket.write('-ERR unsupported\r\n');
      }
    });
  });
  server.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const port=server.address().port;
  const cache=createValkeyCache('redis://edge-user:edge-pass@127.0.0.1:'+port+'/2');
  assert.equal(await cache.setex('edge:key',30,'value'),'OK');
  assert.equal(await cache.get('edge:key'),'value');
  assert.deepEqual(await cache.scan('0','edge:*',100),['0',['edge:key']]);
  await cache.del('edge:key');
  assert.equal(await cache.get('edge:key'),null);
  assert.ok(commands.includes('AUTH'));assert.ok(commands.includes('SELECT'));assert.ok(commands.includes('SETEX'));assert.ok(commands.includes('SCAN'));
});
test('Valkey adapter rejects unsupported schemes and invalid databases',()=>{
  assert.throws(()=>createValkeyCache('https://cache.example.test'));
  assert.throws(()=>createValkeyCache('redis://cache.example.test/not-a-db'));
});
