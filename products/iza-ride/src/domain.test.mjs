import test from 'node:test';
import assert from 'node:assert/strict';
import {assertNavProviderEligible,assertPassengerEligible,quoteFare,transitionTrip,calculateSettlement} from './domain.mjs';
const now=new Date('2027-01-02T10:00:00.000Z');
const cleared={status:'verified',agreementStatus:'signed',permissions:['iza_ride'],validUntil:'2027-02-01T00:00:00.000Z',lastCheckedAt:'2027-01-02T09:58:00.000Z'};
test('NAV clearance is mandatory and current',()=>{
 assert.equal(assertNavProviderEligible(cleared,now),true);
 assert.throws(()=>assertNavProviderEligible({...cleared,status:'pending'},now),/NAV_PROVIDER_NOT_CLEARED/);
 assert.throws(()=>assertNavProviderEligible({...cleared,permissions:[]},now),/NAV_SERVICE_PERMISSION_REQUIRED/);
 assert.throws(()=>assertNavProviderEligible({...cleared,lastCheckedAt:'2027-01-02T09:00:00.000Z'},now),/NAV_PROVIDER_STATUS_STALE/);
 assert.throws(()=>assertNavProviderEligible({...cleared,validUntil:'not-a-date'},now),/NAV_PROVIDER_CLEARANCE_EXPIRED/);
 assert.throws(()=>assertNavProviderEligible({...cleared,lastCheckedAt:'not-a-date'},now),/NAV_PROVIDER_STATUS_STALE/);
 assert.throws(()=>assertNavProviderEligible(cleared,new Date('invalid')),/INVALID_CURRENT_TIME/);
});
test('passenger identity must be verified before booking',()=>{
 assert.equal(assertPassengerEligible({status:'active',identityStatus:'verified'}),true);
 assert.throws(()=>assertPassengerEligible({status:'active',identityStatus:'pending'}),/PASSENGER_IDENTITY_NOT_VERIFIED/);
});
test('fare quote uses integer ZAR cents and minimum fare',()=>{
 assert.deepEqual(quoteFare({baseFareMinor:1500,distanceKm:4.2,durationMinutes:12,perKmMinor:850,perMinuteMinor:100,minimumFareMinor:2500}),{currency:'ZAR',amountMinor:6270});
 assert.throws(()=>quoteFare({baseFareMinor:0,distanceKm:-1,durationMinutes:2,perKmMinor:1,perMinuteMinor:1,minimumFareMinor:1}),/INVALID_FARE_INPUT/);
});
test('trip lifecycle blocks skipping states',()=>{
 assert.equal(transitionTrip('requested','dispatching'),'dispatching');
 assert.throws(()=>transitionTrip('requested','completed'),/INVALID_TRIP_TRANSITION/);
 assert.equal(transitionTrip('in_progress','completed'),'completed');
});
test('driver receives full tip and commission is bounded',()=>{
 assert.deepEqual(calculateSettlement({grossFareMinor:10000,commissionBps:800,tipMinor:500}),{currency:'ZAR',grossFareMinor:10000,commissionMinor:800,driverFareEarningMinor:9200,driverTipMinor:500,driverTotalCreditMinor:9700});
 assert.throws(()=>calculateSettlement({grossFareMinor:10000,commissionBps:4000}),/INVALID_SETTLEMENT_INPUT/);
});

test('NAV timestamps reject impossible calendar dates',()=>{
 assert.throws(()=>assertNavProviderEligible({...cleared,validUntil:'2027-02-31T00:00:00.000Z'},now),/NAV_PROVIDER_CLEARANCE_EXPIRED/);
 assert.throws(()=>assertNavProviderEligible({...cleared,lastCheckedAt:'2027-02-31T09:58:00.000Z'},now),/NAV_PROVIDER_STATUS_STALE/);
});

test('NAV accepts valid date-only expiry and rejects impossible calendar dates',()=>{
 assert.equal(assertNavProviderEligible({...cleared,validUntil:'2027-12-31'},now),true);
 assert.throws(()=>assertNavProviderEligible({...cleared,validUntil:'2027-02-31'},now),/NAV_PROVIDER_CLEARANCE_EXPIRED/);
 assert.throws(()=>assertNavProviderEligible({...cleared,lastCheckedAt:'2027-02-31T09:58:00.000Z'},now),/NAV_PROVIDER_STATUS_STALE/);
});
