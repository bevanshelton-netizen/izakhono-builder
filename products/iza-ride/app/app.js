const $=s=>document.querySelector(s);
const tabs=[...document.querySelectorAll('.tab')];
tabs.forEach(tab=>tab.addEventListener('click',()=>{tabs.forEach(t=>t.classList.toggle('active',t===tab));document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('hidden',p.id!==tab.dataset.panel));}));
async function api(path,options={}){const response=await fetch('/api'+path,{...options,headers:{'content-type':'application/json',...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'SERVICE_UNAVAILABLE');return data;}
async function check(){try{await api('/health');$('#connection').textContent='Preview · awaiting release verification';$('#connection').style.color='';return false;}catch{$('#connection').textContent='Preview · service offline';return false;}}
let pendingBooking=null,pendingQuote=null,pendingIdempotencyKey=null,currentRideId=null;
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
  message.textContent='Ride request received · '+result.id+'. Your request is queued; no driver has been assigned yet.';currentRideId=result.id;
  const track=document.createElement('button');track.className='secondary';track.type='button';track.textContent='Refresh ride status';track.addEventListener('click',refreshPassengerRide);message.append(document.createTextNode(' '),track);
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
async function refreshPassengerRide(){
 if(!currentRideId)return;
 try{const result=await api('/v1/rides/'+currentRideId);const ride=result.ride;$('#ride-message').textContent='Ride '+ride.id+' · '+ride.status.replaceAll('_',' ')+(ride.accepted_at?' · Driver assigned':' · Awaiting driver');}
 catch{$('#ride-message').textContent='Ride status is temporarily unavailable. Your request remains recorded.';}
}
$('#driver-status').addEventListener('click',async()=>{try{const r=await api('/v1/driver/access',{method:'POST',body:'{}'});$('#driver-message').textContent=r.eligible?'Your NAV and vehicle checks currently permit driver access.':'Driver access is blocked pending compliance.';}catch{$('#driver-message').textContent='Driver access service is not connected or your account is not cleared.';}});
async function setDriverAvailability(availability){
 try{const r=await api('/v1/driver/availability',{method:'POST',body:JSON.stringify({availability})});$('#driver-message').textContent='Driver availability: '+r.driver.availability+'.';}
 catch{$('#driver-message').textContent='Availability could not be changed. Confirm NAV clearance and that no active trip is assigned.';}
}
$('#driver-available')?.addEventListener('click',()=>setDriverAvailability('available'));
$('#driver-offline')?.addEventListener('click',()=>setDriverAvailability('offline'));
async function refreshCurrentDriverTrip(){
 const panel=$('#driver-current-trip');panel.replaceChildren();
 try{
  const result=await api('/v1/driver/current-trip');if(!result.trip)return;
  const card=document.createElement('article');card.className='offer-card';
  const heading=document.createElement('b');heading.textContent='Active trip · '+result.trip.id;
  const route=document.createElement('p');route.textContent=(result.trip.pickup_label||'Pickup')+' → '+(result.trip.dropoff_label||'Destination');
  const state=document.createElement('p');state.textContent='Status: '+result.trip.status.replaceAll('_',' ');
  card.append(heading,route,state);
  const next={accepted:'driver_arriving',driver_arriving:'in_progress',in_progress:'completed'}[result.trip.status];
  if(next){
   const action=document.createElement('button');action.className='primary';action.type='button';action.textContent=({driver_arriving:'Mark as arriving',in_progress:'Start trip',completed:'Complete trip'})[next];
   action.addEventListener('click',async()=>{
    action.disabled=true;
    try{await api('/v1/rides/'+result.trip.id+'/transitions',{method:'POST',headers:{'idempotency-key':crypto.randomUUID()},body:JSON.stringify({nextStatus:next})});await refreshCurrentDriverTrip();$('#driver-message').textContent='Trip status updated: '+next.replaceAll('_',' ')+'.';}
    catch{action.disabled=false;$('#driver-message').textContent='Trip status could not be updated. Refresh and verify the current trip.';}
   });card.append(action);
  }
  panel.append(card);
 }catch{const note=document.createElement('p');note.className='notice';note.textContent='Current trip details are unavailable.';panel.append(note);}
}
async function refreshDriverOffers(){
 const list=$('#driver-offers');list.replaceChildren();$('#driver-message').textContent='Checking NAV clearance and available trip offers…';
 try{
  const result=await api('/v1/driver/offers');await refreshCurrentDriverTrip();$('#driver-message').textContent='Availability: '+result.availability+'. '+result.offers.length+' current offer(s).';
  if(!result.offers.length){const empty=document.createElement('p');empty.className='notice';empty.textContent='No active dispatch offers at the moment.';list.append(empty);return;}
  for(const offer of result.offers){
   const card=document.createElement('article');card.className='offer-card';
   const route=document.createElement('b');route.textContent=(offer.pickup_label||'Pickup')+' → '+(offer.dropoff_label||'Destination');
   const detail=document.createElement('p');detail.textContent=new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(Number(offer.quoted_fare_minor)/100)+' · '+(Number(offer.distance_m)/1000).toFixed(1)+' km · '+offer.seats_required+' seat(s)';
   const accept=document.createElement('button');accept.className='primary';accept.type='button';accept.textContent='Accept trip';
   const decline=document.createElement('button');decline.className='secondary';decline.type='button';decline.textContent='Decline';
   const respond=async response=>{
    accept.disabled=true;decline.disabled=true;
    try{await api('/v1/dispatch/offers/'+offer.id+'/respond',{method:'POST',headers:{'idempotency-key':crypto.randomUUID()},body:JSON.stringify({response})});await refreshCurrentDriverTrip();$('#driver-message').textContent=response==='accept'?'Trip accepted. Follow the assigned trip instructions.':'Offer declined.';await refreshDriverOffers();}
    catch(error){$('#driver-message').textContent=error.message==='DRIVER_NOT_AVAILABLE'?'You already have an active trip or are not available.':'This offer is no longer available.';await refreshDriverOffers();}
   };
   accept.addEventListener('click',()=>respond('accept'));decline.addEventListener('click',()=>respond('decline'));
   card.append(route,detail,accept,decline);list.append(card);
  }
 }catch{$('#driver-message').textContent='Driver offer inbox is unavailable or your NAV/provider access is not cleared.';}
}
$('#refresh-offers')?.addEventListener('click',refreshDriverOffers);
$('#share-location')?.addEventListener('click',()=>{
 if(!navigator.geolocation){$('#driver-message').textContent='This browser does not provide location services.';return;}
 $('#driver-message').textContent='Requesting your permission to share one location update…';
 navigator.geolocation.getCurrentPosition(async position=>{
  try{
   await api('/v1/driver/location',{method:'POST',body:JSON.stringify({location:{lat:position.coords.latitude,lng:position.coords.longitude},accuracyM:position.coords.accuracy,recordedAt:new Date(position.timestamp).toISOString()})});
   $('#driver-message').textContent='Location update received. Sharing is one-time; press again when you want to refresh it.';
  }catch{$('#driver-message').textContent='Location was not accepted. Confirm driver access and an active availability or trip state.';}
 },error=>{$('#driver-message').textContent=error.code===1?'Location permission was not granted. No location was shared.':'Location could not be determined. Try again when GPS is available.';},{enableHighAccuracy:true,maximumAge:0,timeout:12000});
});

$('#fleet-status').addEventListener('click',async()=>{try{const r=await api('/v1/fleet/access',{method:'POST',body:'{}'});$('#fleet-message').textContent='Fleet status: '+r.fleet.status;}catch{$('#fleet-message').textContent='Fleet access service is not connected or NAV clearance is missing.';}});
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});check();
