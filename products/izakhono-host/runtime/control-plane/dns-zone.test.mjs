import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRecord, normalizeZoneRecords, validateZoneName } from './dns-zone.mjs';

test('accepts tenant zones under .iz and rejects the TLD apex', () => {
  assert.equal(validateZoneName('academy.iz'), 'academy.iz');
  assert.throws(() => validateZoneName('iz'));
  assert.throws(() => validateZoneName('academy.com'));
});

test('normalizes a valid A record and rejects private addresses', () => {
  assert.deepEqual(
    (({name,type,ttl,value}) => ({name,type,ttl,value}))(normalizeRecord({type:'A',value:'8.8.8.8'}, 'academy.iz')),
    {name:'@',type:'A',ttl:3600,value:'8.8.8.8'}
  );
  assert.throws(() => normalizeRecord({type:'A',value:'192.168.1.10'}, 'academy.iz'));
});

test('rejects CNAME at apex and CNAME coexistence', () => {
  assert.throws(() => normalizeRecord({name:'@',type:'CNAME',value:'target.example'}, 'academy.iz'));
  assert.throws(() => normalizeZoneRecords([
    {name:'www',type:'CNAME',value:'target.example'},
    {name:'www',type:'TXT',value:'not-allowed'}
  ], 'academy.iz'));
});

test('validates MX, TXT and CAA records', () => {
  assert.equal(normalizeRecord({type:'MX',value:'mail.example',priority:20}, 'academy.iz').priority, 20);
  assert.equal(normalizeRecord({type:'TXT',value:'v=spf1 -all'}, 'academy.iz').value, 'v=spf1 -all');
  assert.equal(normalizeRecord({type:'CAA',tag:'issue',value:'letsencrypt.org'}, 'academy.iz').tag, 'issue');
});

test('rejects invalid TTL, malformed targets and duplicate records', () => {
  assert.throws(() => normalizeRecord({type:'TXT',value:'x',ttl:5}, 'academy.iz'));
  assert.throws(() => normalizeRecord({type:'NS',value:'bad host'}, 'academy.iz'));
  assert.throws(() => normalizeZoneRecords([
    {type:'TXT',value:'same'},
    {type:'TXT',value:'same'}
  ], 'academy.iz'));
});
