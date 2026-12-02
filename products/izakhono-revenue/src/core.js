export const CREATOR_PLATFORM_FEE_BPS=1000;
export const PERMITTED_CREATOR_DEDUCTION_TYPES=new Set([
  'refund','chargeback','processor_fee','tax_remitted','third_party_rights_licence'
]);

export function creatorSplit(grossMinor,{deductions=[],feeBps=CREATOR_PLATFORM_FEE_BPS,agreementReference,approvedOverride=false}={}){
  const gross=Number(grossMinor),bps=Number(feeBps);
  if(!Number.isSafeInteger(gross)||gross<0)throw new Error('grossMinor must be a non-negative safe integer');
  if(!Number.isInteger(bps)||bps<0||bps>10000)throw new Error('feeBps must be between 0 and 10000');
  if(bps!==CREATOR_PLATFORM_FEE_BPS&&!canOverrideCreatorFee({agreementReference,approved:approvedOverride})) {
    throw new Error('creator_fee_override_requires_approved_written_agreement');
  }
  if(!Array.isArray(deductions))throw new Error('deductions must be an array');
  let deductionTotal=0n;
  const normalized=deductions.map((item)=>{
    if(!item||typeof item!=='object')throw new Error('invalid_deduction');
    const type=String(item.type||'').trim();
    const amount=Number(item.amount_minor);
    const reference=String(item.reference||'').trim();
    if(!PERMITTED_CREATOR_DEDUCTION_TYPES.has(type))throw new Error('unpermitted_creator_deduction');
    if(!Number.isSafeInteger(amount)||amount<0)throw new Error('deduction_amount_must_be_a_non_negative_safe_integer');
    if(!reference)throw new Error('deduction_reference_required');
    deductionTotal+=BigInt(amount);
    return {type,amount_minor:amount,reference};
  });
  if(deductionTotal>BigInt(gross))throw new Error('deductions_exceed_gross_receipts');
  const distributable=BigInt(gross)-deductionTotal;
  // Round the platform fee to the nearest minor unit; the creator receives the exact remainder.
  const platform=(distributable*BigInt(bps)+5000n)/10000n;
  const creator=distributable-platform;
  return {
    gross_minor:gross,
    permitted_deductions_minor:Number(deductionTotal),
    deductions:normalized,
    distributable_minor:Number(distributable),
    platform_fee_minor:Number(platform),
    creator_minor:Number(creator),
    fee_bps:bps
  };
}

export function classifyRevenue(input={}){
  const kind=String(input.kind||'').trim();
  if(['radio_advertising','show_sponsorship','platform_subscription','academy_fee','platform_service'].includes(kind)){
    return {beneficial_owner:'izakhono',creator_split:false};
  }
  if(['creator_royalty','creator_booking','creator_marketplace','creator_content_revenue','creator_sponsorship_share'].includes(kind)){
    return {beneficial_owner:'creator',creator_split:true};
  }
  return {beneficial_owner:'review',creator_split:false};
}

export function canOverrideCreatorFee({agreementReference,approved=false}={}){
  return Boolean(approved&&String(agreementReference||'').trim().length>=3);
}

export function bookingTransition(current,next){
  const graph={
    submitted:['accepted','rejected','cancelled'],
    accepted:['in_progress','cancelled'],
    in_progress:['delivered','cancelled'],
    delivered:['closed'],
    rejected:[],closed:[],cancelled:[]
  };
  if(!graph[current]?.includes(next))throw new Error(`Invalid booking transition: ${current} -> ${next}`);
  return next;
}
