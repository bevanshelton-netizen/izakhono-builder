import net from 'node:net';

function encodeCommand(args) {
  const parts = [Buffer.from('*' + args.length + '\r\n')];
  for (const arg of args) {
    const value = Buffer.isBuffer(arg) ? arg : Buffer.from(String(arg));
    parts.push(Buffer.from('$' + value.length + '\r\n'),value,Buffer.from('\r\n'));
  }
  return Buffer.concat(parts);
}
function parseReply(buffer, offset=0) {
  if (offset >= buffer.length) return null;
  const marker=String.fromCharCode(buffer[offset]);
  const lineEnd=buffer.indexOf('\r\n',offset);
  if(lineEnd<0) return null;
  const line=buffer.toString('utf8',offset+1,lineEnd);
  const next=lineEnd+2;
  if(marker==='+') return {value:line,next};
  if(marker==='-') throw new Error('Valkey command rejected: '+line);
  if(marker===':') return {value:Number(line),next};
  if(marker==='$'){
    const length=Number(line);
    if(length===-1) return {value:null,next};
    if(!Number.isInteger(length)||length<0) throw new Error('invalid Valkey bulk length');
    if(buffer.length<next+length+2) return null;
    return {value:buffer.toString('utf8',next,next+length),next:next+length+2};
  }
  if(marker==='*'){
    const count=Number(line);
    if(count===-1) return {value:null,next};
    if(!Number.isInteger(count)||count<0||count>100000) throw new Error('invalid Valkey array length');
    const values=[]; let cursor=next;
    for(let i=0;i<count;i++){const item=parseReply(buffer,cursor);if(!item)return null;values.push(item.value);cursor=item.next;}
    return {value:values,next:cursor};
  }
  throw new Error('unsupported Valkey response');
}

export function createValkeyCache(redisUrl, timeoutMs=1500) {
  const url=new URL(redisUrl);
  if(!['redis:'].includes(url.protocol)) throw new Error('EDGE Valkey URL must use redis:// on the private network');
  const host=url.hostname;
  const port=Number(url.port||6379);
  const password=url.password?decodeURIComponent(url.password):'';
  const username=url.username?decodeURIComponent(url.username):'';
  const database=Number(url.pathname.replace(/^\//,'')||0);
  if(!host||!Number.isInteger(port)||port<1||port>65535||!Number.isInteger(database)||database<0) throw new Error('invalid EDGE Valkey URL');

  async function command(args) {
    const setup=[];
    if(password) setup.push(username?['AUTH',username,password]:['AUTH',password]);
    if(database!==0) setup.push(['SELECT',String(database)]);
    const commands=[...setup,args];
    return new Promise((resolve,reject)=>{
      const socket=net.createConnection({host,port});
      let buffer=Buffer.alloc(0), parsed=0, lastValue, settled=false;
      const finish=(error,value)=>{
        if(settled)return;settled=true;socket.destroy();
        if(error)reject(error);else resolve(value);
      };
      socket.setTimeout(timeoutMs,()=>finish(new Error('Valkey connection timed out')));
      socket.on('error',error=>finish(error));
      socket.on('connect',()=>socket.write(Buffer.concat(commands.map(encodeCommand))));
      socket.on('data',chunk=>{
        buffer=Buffer.concat([buffer,chunk]);
        try {
          while(parsed<commands.length){
            const reply=parseReply(buffer);
            if(!reply)break;
            lastValue=reply.value;buffer=buffer.subarray(reply.next);parsed++;
          }
          if(parsed===commands.length)finish(null,lastValue);
        } catch(error) { finish(error); }
      });
    });
  }
  return {
    get: key => command(['GET',key]),
    setex: (key,seconds,value) => command(['SETEX',key,String(seconds),value]),
    sadd: (key,value) => command(['SADD',key,value]),
    srem: (key,value) => command(['SREM',key,value]),
    smembers: key => command(['SMEMBERS',key]),
    del: (...keys) => keys.length ? command(['DEL',...keys]) : Promise.resolve(0)
  };
}
