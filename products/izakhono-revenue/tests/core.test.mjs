import test from 'node:test';
import assert from 'node:assert/strict';
import {creatorSplit,classifyRevenue,canOverrideCreatorFee,bookingTransition} from '../src/core.js';

test('creator default is 90/10 on distributable revenue',()=>assert.deepEqual(
  creatorSplit(100000),
  {gross_minor:100000,permitted_deductions_minor:0,deductions:[],distributable_minor:100000,platform_fee_minor:10000,creator_minor:90000,fee_bps:1000}
));
test('permitted itemised deductions are removed before the 90/10 split',()=>assert.deepEqual(
  creatorSplit(10000,{deductions:[{type:'processor_fee',amount_minor:300,reference:'processor:fee-1'}]}),
  {gross_minor:10000,permitted_deductions_minor:300,deductions:[{type:'processor_fee',amount_minor:300,reference:'processor:fee-1'}],distributable_minor:9700,platform_fee_minor:970,creator_minor:8730,fee_bps:1000}
));
test('unknown and unreferenced deductions are rejected',()=>{
  assert.throws(()=>creatorSplit(10000,{deductions:[{type:'marketing',amount_minor:100,reference:'mkt-1'}]}),/unpermitted_creator_deduction/);
  assert.throws(()=>creatorSplit(10000,{deductions:[{type:'processor_fee',amount_minor:100}]}),/deduction_reference_required/);
});
test('deductions cannot exceed actual gross receipts',()=>assert.throws(
  ()=>creatorSplit(10000,{deductions:[{type:'refund',amount_minor:10001,reference:'refund:1'}]}),
  /deductions_exceed_gross_receipts/
));
test('non-default split requires an approved written agreement reference',()=>{
  assert.throws(()=>creatorSplit(10000,{feeBps:1500}),/creator_fee_override_requires_approved_written_agreement/);
  assert.equal(creatorSplit(10000,{feeBps:1500,agreementReference:'AG-42',approvedOverride:true}).platform_fee_minor,1500);
});
test('ALLEGRO own ad income is not creator split',()=>assert.deepEqual(classifyRevenue({kind:'radio_advertising'}),{beneficial_owner:'izakhono',creator_split:false}));
test('creator royalties are split',()=>assert.equal(classifyRevenue({kind:'creator_royalty'}).creator_split,true));
test('fee override requires approved written reference',()=>{assert.equal(canOverrideCreatorFee({agreementReference:'AG-42',approved:true}),true);assert.equal(canOverrideCreatorFee({agreementReference:'',approved:true}),false)});
test('booking state machine rejects skips',()=>assert.throws(()=>bookingTransition('submitted','delivered')));
