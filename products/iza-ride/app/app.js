const $=s=>document.querySelector(s);
const tabs=[...document.querySelectorAll('.tab')];
tabs.forEach(tab=>tab.addEventListener('click',()=>{tabs.forEach(t=>t.classList.toggle('active',t===tab));document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('hidden',p.id!==tab.dataset.panel));}));
async function api(path,options={}){const response=await fetch('/api'+path,{...options,headers:{'content-type':'application/json',...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'SERVICE_UNAVAILABLE');return data;}
async function check(){try{await api('/health');$('#connection').textContent='Preview · awaiting release verification';$('#connection').style.color='';return false;}catch{$('#connection').textContent='Preview · service offline';return false;}}
$('#quote-form').addEventListener('submit',async e=>{
 e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));const message=$('#ride-message');message.textContent='Checking route and live fare service…';
 const payload={pickupAddress:data.pickup,dropoffAddress:data.destination,pickupLabel:data.pickup,dropoffLabel:data.destination,rideType:data.rideType,seatsRequired:Number(data.seats)};
 try{const result=await api('/v1/rides/quotes',{method:'POST',body:JSON.stringify(payload)});const amount=new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(result.amountMinor/100);message.textContent='Estimated fare: '+amount+' · '+result.route.distanceKm.toFixed(1)+' km. No ride is booked until you confirm.';}
 catch(error){message.textContent=error.message==='ROUTE_UNAVAILABLE'?'We could not verify this route. Check the addresses and try again.':'Live fare service is not connected. No fare or booking has been created.';}
});
$('#driver-status').addEventListener('click',async()=>{try{const r=await api('/v1/driver/access',{method:'POST',body:'{}'});$('#driver-message').textContent=r.eligible?'Your NAV and vehicle checks currently permit driver access.':'Driver access is blocked pending compliance.';}catch{$('#driver-message').textContent='Driver access service is not connected or your account is not cleared.';}});
$('#fleet-status').addEventListener('click',async()=>{try{const r=await api('/v1/fleet/access',{method:'POST',body:'{}'});$('#fleet-message').textContent='Fleet status: '+r.fleet.status;}catch{$('#fleet-message').textContent='Fleet access service is not connected or NAV clearance is missing.';}});
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});check();
