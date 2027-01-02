const $=s=>document.querySelector(s);
const tabs=[...document.querySelectorAll('.tab')];
tabs.forEach(tab=>tab.addEventListener('click',()=>{tabs.forEach(t=>t.classList.toggle('active',t===tab));document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('hidden',p.id!==tab.dataset.panel));}));
async function api(path,options={}){const response=await fetch('/api'+path,{...options,headers:{'content-type':'application/json',...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'SERVICE_UNAVAILABLE');return data;}
async function check(){try{await api('/health');$('#connection').textContent='Preview · awaiting release verification';$('#connection').style.color='';return false;}catch{$('#connection').textContent='Preview · service offline';return false;}}
let pendingBooking=null,pendingQuote=null,pendingIdempotencyKey=null;
function clearPendingBooking(){pendingBooking=null;pendingQuote=null;pendingIdempotencyKey=null;$('#confirm-ride')?.remove();}
$('#quote-form').addEventListener('submit',async e=>{
 e.preventDefault();clearPendingBooking();
 const data=Object.fromEntries(new FormData(e.currentTarget));const message=$('#ride-message');message.textContent='Checking route and live fare service…';
 const payload={pickupAddress:data.pickup,dropoffAddress:data.destination,pickupLabel:data.pickup,dropoffLabel:data.destination,rideType:data.rideType,seatsRequired:Number(data.seats)};
 try{
  const result=await api('/v1/rides/quotes',{method:'POST',body:JSON.stringify(payload)});
  const amount=new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(result.amountMinor/100);
  message.textContent='Estimated fare: '+amount+' · '+result.route.distanceKm.toFixed(1)+' km. Review the fare and confirm within two minutes.';
  pendingQuote=result;pendingBooking={...payload,acceptedQuoteId:result.quoteId,acceptedAmountMinor:result.amountMinor,acceptedPricingVersion:result.pricingVersion,acceptedQuoteExpiresAt:result.expiresAt};pendingIdempotencyKey=crypto.randomUUID();
  const button=document.createElement('button');button.id='confirm-ride';button.className='primary';button.type='button';button.textContent='Confirm and request ride';button.addEventListener('click',confirmRide);e.currentTarget.append(button);
 }catch(error){message.textContent=error.message==='ROUTE_UNAVAILABLE'?'We could not verify this route. Check the addresses and try again.':'Live fare service is not connected. No fare or booking has been created.';}
});
async function confirmRide(){
 const message=$('#ride-message');const button=$('#confirm-ride');if(!pendingBooking||!pendingQuote)return;
 if(Date.parse(pendingQuote.expiresAt)<=Date.now()){message.textContent='This quote has expired. Request a fresh fare estimate.';button.disabled=true;return;}
 button.disabled=true;button.textContent='Requesting ride…';
 try{
  const bookingKey=pendingIdempotencyKey;
  const result=await api('/v1/rides',{method:'POST',headers:{'idempotency-key':bookingKey},body:JSON.stringify(pendingBooking)});
  clearPendingBooking();
  message.textContent='Ride request received · '+result.id+'. Your request is queued; no driver has been assigned yet.';
  try{
   const payment=await api('/v1/rides/'+result.id+'/payment-intent',{method:'POST',headers:{'idempotency-key':'pay-'+bookingKey},body:'{}'});
   const link=document.createElement('a');link.href=payment.checkoutUrl;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Continue to secure iKhokha payment';
   message.append(document.createTextNode(' '),link);
  }catch{message.append(document.createTextNode(' Payment checkout is not yet enabled; your ride request is recorded but no payment was taken.'));}
 }catch(error){
  if(['QUOTE_CHANGED','QUOTE_EXPIRED','QUOTE_ACCEPTANCE_REQUIRED'].includes(error.message)){message.textContent='The fare changed or expired. Request a fresh estimate before booking.';clearPendingBooking();return;}
  message.textContent=error.message==='PASSENGER_IDENTITY_NOT_VERIFIED'?'Passenger identity verification is required before a paid ride can be booked.':'Ride request was not confirmed. You may retry safely.';
  button.disabled=false;button.textContent='Retry ride request';
 }
}
$('#driver-status').addEventListener('click',async()=>{try{const r=await api('/v1/driver/access',{method:'POST',body:'{}'});$('#driver-message').textContent=r.eligible?'Your NAV and vehicle checks currently permit driver access.':'Driver access is blocked pending compliance.';}catch{$('#driver-message').textContent='Driver access service is not connected or your account is not cleared.';}});
$('#fleet-status').addEventListener('click',async()=>{try{const r=await api('/v1/fleet/access',{method:'POST',body:'{}'});$('#fleet-message').textContent='Fleet status: '+r.fleet.status;}catch{$('#fleet-message').textContent='Fleet access service is not connected or NAV clearance is missing.';}});
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});check();
