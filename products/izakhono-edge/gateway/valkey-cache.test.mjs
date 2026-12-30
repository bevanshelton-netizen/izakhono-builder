import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createValkeyCache } from './valkey-cache.mjs';

function readCommand(buffer) {
  const lines=buffer.toString('utf8').split('\r\n');
  const count=Number(lines[0]?.slice(1));
  if(!Number.isInteger(count))return null;
  const args=[];let i=1;
  for(let n=0;n<count;n++){
    const length=Number(lines[i++]?.slice(1));if(!Number.isInteger(length))return null;
    const value=lines[i++];if(value===undefined||Buffer.byteLength(value)!==length)return null;
    args.push(value);
  }
  return {args,bytes:Buffer.byteLength(lines.slice(0,i).join('\r\n')+'\r\n')};
}
test('Valkey adapter authenticates, stores, reads, indexes and deletes cache entries',async t=>{
  const values=new Map(),sets=new Map(),commands=[];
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
        if(command==='SADD'){const set=sets.get(args[0])||new Set();set.add(args[1]);sets.set(args[0],set);socket.write(':1\r\n');continue;}
        if(command==='SMEMBERS'){const items=[...(sets.get(args[0])||[])];socket.write('*'+items.length+'\r\n'+items.map(x=>'$'+Buffer.byteLength(x)+'\r\n'+x+'\r\n').join(''));continue;}
        if(command==='SREM'){const set=sets.get(args[0])||new Set();const removed=set.delete(args[1]);sets.set(args[0],set);socket.write(':'+(removed?1:0)+'\\r\\n');continue;}
        if(command==='DEL'){let n=0;for(const key of args){if(values.delete(key))n++;for(const set of sets.values())set.delete(key);}socket.write(':'+n+'\r\n');continue;}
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
  await cache.sadd('edge:index','edge:key');
  assert.deepEqual(await cache.smembers('edge:index'),['edge:key']);
  await cache.srem('edge:index','edge:key');
  await cache.del('edge:key','edge:index');
  assert.ok(commands.includes('AUTH'));assert.ok(commands.includes('SELECT'));assert.ok(commands.includes('SETEX'));
});
test('Valkey adapter rejects unsupported schemes and invalid databases',()=>{
  assert.throws(()=>createValkeyCache('https://cache.example.test'));
  assert.throws(()=>createValkeyCache('redis://cache.example.test/not-a-db'));
});
