import test from 'node:test';
import assert from 'node:assert/strict';
import { renderZone } from './zone-renderer.mjs';

const base = {
  zone: 'example.org',
  serial: 2026123001,
  ttl: 300,
  nameservers: ['ns1.dns.example.org','ns2.dns.example.org'],
  records: [
    {type:'A',name:'@',value:'1.1.1.1',ttl:300},
    {type:'MX',name:'@',value:'mail.example.org',priority:10,ttl:300},
    {type:'TXT',name:'@',value:'v=spf1 -all',ttl:300},
    {type:'CNAME',name:'www',value:'example.org',ttl:300}
  ]
};

test('renders a deterministic authoritative zone with SOA and two NS records', () => {
  const text = renderZone(base);
  assert.match(text,/\$ORIGIN example\.org\./);
  assert.match(text,/@ IN SOA ns1\.dns\.example\.org\./);
  assert.match(text,/@ 300 IN NS ns1\.dns\.example\.org\./);
  assert.match(text,/@ 300 IN NS ns2\.dns\.example\.org\./);
  assert.match(text,/www\.example\.org\. 300 IN CNAME example\.org\./);
  assert.equal(text,renderZone(structuredClone(base)));
});

test('rejects invalid zones, single nameserver and out-of-zone owners', () => {
  assert.throws(()=>renderZone({...base,zone:'not a domain'}));
  assert.throws(()=>renderZone({...base,nameservers:['ns1.example.org']}));
  assert.throws(()=>renderZone({...base,records:[{type:'A',name:'attacker.net.',value:'1.1.1.1'}]}));
});

test('rejects malformed record data and unsafe text', () => {
  assert.throws(()=>renderZone({...base,records:[{type:'A',name:'@',value:'127.0.0.1'}]}),/public IPv4/);
  assert.throws(()=>renderZone({...base,records:[{type:'AAAA',name:'@',value:'::1'}]}),/public IPv6/);
  assert.throws(()=>renderZone({...base,records:[{type:'MX',name:'@',value:'mail.example.org',priority:-1}]}));
  assert.throws(()=>renderZone({...base,records:[{type:'TXT',name:'@',value:'bad\nrecord'}]}));
  assert.throws(()=>renderZone({...base,records:[{type:'CNAME',name:'www',value:'attacker..net'}]}));
});

test('escapes TXT and supports CAA and SRV records', () => {
  const text=renderZone({...base,records:[
    {type:'TXT',name:'@',value:'quoted "value"'},
    {type:'CAA',name:'@',flags:0,tag:'issue',value:'letsencrypt.org'},
    {type:'SRV',name:'_https._tcp',priority:10,weight:5,port:443,value:'service.example.org'}
  ]});
  assert.ok(text.includes('TXT "quoted \\"value\\""'));
  const longText=renderZone({...base,records:[{type:'TXT',name:'@',value:'x'.repeat(600)}]});
  assert.match(longText,/"x{255}" "x{255}" "x{90}"/);
  assert.match(text,/CAA 0 issue/);
  assert.match(text,/SRV 10 5 443 service\.example\.org\./);
});
