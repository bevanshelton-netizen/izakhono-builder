import { createNavRouteClient } from './nav-route-client.mjs'

(() => {
 const $=id=>document.getElementById(id);
 const capabilities={gps:'Geolocation',speechSynthesis:'Spoken prompts',speechRecognition:'Voice commands',media:'Audio output'};
 const caps=[];
 for(const [key,label] of Object.entries(capabilities)){
  const ok=key==='gps'?'geolocation'in navigator:key==='speechSynthesis'?'speechSynthesis'in window:key==='speechRecognition'?('SpeechRecognition'in window||'webkitSpeechRecognition'in window):true;
  caps.push('<span class="cap">'+(ok?'✓ ':'— ')+label+'</span>');
 }
 $('capabilities').innerHTML=caps.join('');
 let recognition=null;
 const navBaseUrl=String(window.IZA_RIDE_CONFIG?.navBaseUrl||'');
 let navClient=null,activeTrip=null;
 try { if(navBaseUrl) navClient=createNavRouteClient({baseUrl:navBaseUrl}); } catch(error) { $('voiceStatus').textContent='NAV configuration unavailable: '+error.message; }
 function setActiveTrip(trip) {
  const end=trip?.destination;
  if(!trip||typeof trip.tripId!=='string'||!end||!Number.isFinite(Number(end.lat))||!Number.isFinite(Number(end.lng))) {
   activeTrip=null;$('tripState').textContent='NO ACTIVE TRIP';return;
  }
  activeTrip={tripId:trip.tripId,destination:{lat:Number(end.lat),lng:Number(end.lng)}};
  $('tripState').textContent='TRIP ROUTE READY';\n  $('destination').textContent=typeof end.label==='string'&&end.label.trim()?end.label:'Assigned destination';
 }
 // Navigation context only; this event never authorizes a driver or dispatch.
 // A future authenticated dispatch/session adapter must emit it.
 window.addEventListener('iza-ride:active-trip',event=>setActiveTrip(event.detail));
 async function navigateAssignedTrip() {
  if(!navClient){$('voiceStatus').textContent='IZAKHONO NAV is not configured for this runtime.';return;}
  if(!activeTrip){$('voiceStatus').textContent='No active trip data has been supplied by the dispatch session. NAV will start after a verified assignment.';return;}
  if(!('geolocation'in navigator)){$('voiceStatus').textContent='Vehicle location is unavailable. NAV cannot calculate a route.';return;}
  $('voiceStatus').textContent='Getting vehicle location for IZAKHONO NAV…';
  navigator.geolocation.getCurrentPosition(async position=>{
   try {
    const route=await navClient.route({start:{lat:position.coords.latitude,lng:position.coords.longitude},end:activeTrip.destination,profile:'driving'});
    const km=(route.distance/1000).toFixed(1),minutes=Math.max(1,Math.round(route.duration/60));
    $('voiceStatus').textContent='IZAKHONO NAV route confirmed: '+km+' km, about '+minutes+' minutes. Follow approved vehicle display and voice directions.';
    speak('Navigation route confirmed. '+km+' kilometres. Approximately '+minutes+' minutes.');
   } catch(error) {$('voiceStatus').textContent=error.message;}
  },()=>{$('voiceStatus').textContent='Vehicle location permission or GPS is unavailable. No route was calculated.';},{enableHighAccuracy:true,maximumAge:5000,timeout:10000});
 }
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(Recognition){recognition=new Recognition();recognition.lang='en-ZA';recognition.continuous=false;recognition.interimResults=false;recognition.onresult=e=>{const phrase=e.results[0][0].transcript.toLowerCase();$('voiceStatus').textContent='Heard: '+phrase+'. Demo only — dispatch commands are not connected.';if(phrase.includes('status'))speak('No active trip. System is in demonstration mode.');if(phrase.includes('help')||phrase.includes('emergency'))$('sosStatus').textContent='Voice emergency phrase detected, but live emergency dispatch is not connected.';};recognition.onerror=()=>{$('voiceStatus').textContent='Voice input unavailable. Use compatible vehicle controls.';};}
 function speak(text){if('speechSynthesis'in window){speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(text));}}
 $('voiceBtn').addEventListener('click',()=>{if(!recognition){$('voiceStatus').textContent='This radio browser does not support speech recognition. No phone is required, but this feature needs a supported built-in voice interface.';return;}try{$('voiceStatus').textContent='Listening…';recognition.start();}catch{$('voiceStatus').textContent='Voice session unavailable. Try again when parked.';}});
 $('navBtn').addEventListener('click',navigateAssignedTrip);
 $('verifyBtn').addEventListener('click',()=>{const pin=$('pin').value.trim();$('verifyStatus').textContent=/^\d{4,6}$/.test(pin)?'Not verified: secure identity service is not connected. Do not board based on this demo.':'Enter the trip PIN supplied for this booking.';});
 let holdTimer=null,held=false;
 const sos=$('sosBtn');
 const start=()=>{held=false;holdTimer=setTimeout(()=>{held=true;$('sosStatus').textContent='SOS request not sent: authenticated control-centre connection is not configured.';},1500);};
 const stop=()=>{clearTimeout(holdTimer);if(!held)$('sosStatus').textContent='Press and hold for 1.5 seconds to request assistance.';};
 sos.addEventListener('pointerdown',start);sos.addEventListener('pointerup',stop);sos.addEventListener('pointerleave',stop);sos.addEventListener('pointercancel',stop);
 if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
})();