import test from 'node:test';
import assert from 'node:assert/strict';
import {distanceKm,eligibleDispatchCandidates} from './dispatch.mjs';
const now=new Date('2027-01-02T10:00:00Z');
const valid={id:'d1',accountStatus:'active',availability:'available',identityStatus:'verified',licenceStatus:'valid',licenceValidUntil:'2027-12-31',location:{lat:-25.667,lng:27.242},nav:{status:'verified',agreementStatus:'signed',permissions:['iza_ride'],validUntil:'2027-12-31T00:00:00Z',lastCheckedAt:'2027-01-02T09:59:00Z'},vehicle:{id:'v1',status:'active',verificationStatus:'verified',seats:4,roadworthyUntil:'2027-12-31',insuranceUntil:'2027-12-31',operatingPermitUntil:'2027-12-31'}};
test('haversine distance is finite and symmetric',()=>{const a={lat:-25.667,lng:27.242},b={lat:-25.65,lng:27.26};assert.ok(distanceKm(a,b)>0);assert.equal(distanceKm(a,b),distanceKm(b,a));assert.throws(()=>distanceKm(a,{lat:91,lng:0}),/INVALID_COORDINATES/)});
test('dispatch returns only compliant available nearby providers in stable order',()=>{const pickup={lat:-25.667,lng:27.242};const result=eligibleDispatchCandidates({drivers:[{...valid,id:'z'},{...valid,id:'a',location:{lat:-25.668,lng:27.242}},{...valid,id:'bad',nav:{...valid.nav,status:'suspended'}},{...valid,id:'far',location:{lat:-26.5,lng:27.2}}],pickup,now,maxDistanceKm:15});assert.deepEqual(result.map(x=>x.driverId),['z','a'])});
test('dispatch excludes expired vehicle compliance and insufficient seats',()=>{assert.equal(eligibleDispatchCandidates({drivers:[{...valid,vehicle:{...valid.vehicle,insuranceUntil:'2026-01-01'}}],pickup:valid.location,now}).length,0);assert.equal(eligibleDispatchCandidates({drivers:[valid],pickup:valid.location,now,seatsRequired:7}).length,0)});
test('dispatch rejects malformed NAV, licence and vehicle expiry dates',()=>{assert.equal(eligibleDispatchCandidates({drivers:[{...valid,nav:{...valid.nav,lastCheckedAt:'not-a-date'}}],pickup:valid.location,now}).length,0);assert.equal(eligibleDispatchCandidates({drivers:[{...valid,licenceValidUntil:'not-a-date'}],pickup:valid.location,now}).length,0);assert.equal(eligibleDispatchCandidates({drivers:[{...valid,vehicle:{...valid.vehicle,insuranceUntil:'not-a-date'}}],pickup:valid.location,now}).length,0)});
test('dispatch rejects invalid evaluation time',()=>{assert.throws(()=>eligibleDispatchCandidates({drivers:[valid],pickup:valid.location,now:new Date('invalid')}),/INVALID_DISPATCH_INPUT/)});

test('dispatch rejects impossible calendar dates rather than normalizing them',()=>{
 assert.equal(eligibleDispatchCandidates({drivers:[{...valid,licenceValidUntil:'2027-02-31'}],pickup:valid.location,now}).length,0);
 assert.equal(eligibleDispatchCandidates({drivers:[{...valid,licenceValidUntil:'2027-02-29'}],pickup:valid.location,now}).length,0);
 assert.equal(eligibleDispatchCandidates({drivers:[{...valid,vehicle:{...valid.vehicle,roadworthyUntil:'2027-02-31'}}],pickup:valid.location,now}).length,0);
 assert.equal(eligibleDispatchCandidates({drivers:[{...valid,vehicle:{...valid.vehicle,operatingPermitUntil:'2027-02-29'}}],pickup:valid.location,now}).length,0);
});
