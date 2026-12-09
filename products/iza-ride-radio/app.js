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
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(Recognition){recognition=new Recognition();recognition.lang='en-ZA';recognition.continuous=false;recognition.interimResults=false;recognition.onresult=e=>{const phrase=e.results[0][0].transcript.toLowerCase();$('voiceStatus').textContent='Heard: '+phrase+'. Demo only — dispatch commands are not connected.';if(phrase.includes('status'))speak('No active trip. System is in demonstration mode.');if(phrase.includes('help')||phrase.includes('emergency'))$('sosStatus').textContent='Voice emergency phrase detected, but live emergency dispatch is not connected.';};recognition.onerror=()=>{$('voiceStatus').textContent='Voice input unavailable. Use compatible vehicle controls.';};}
 function speak(text){if('speechSynthesis'in window){speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(text));}}
 $('voiceBtn').addEventListener('click',()=>{if(!recognition){$('voiceStatus').textContent='This radio browser does not support speech recognition. No phone is required, but this feature needs a supported built-in voice interface.';return;}try{$('voiceStatus').textContent='Listening…';recognition.start();}catch{$('voiceStatus').textContent='Voice session unavailable. Try again when parked.';}});
 $('navBtn').addEventListener('click',()=>{$('voiceStatus').textContent='NAV routing is not connected yet. No external route provider is called from this demo.';});
 $('verifyBtn').addEventListener('click',()=>{const pin=$('pin').value.trim();$('verifyStatus').textContent=/^\d{4,6}$/.test(pin)?'Not verified: secure identity service is not connected. Do not board based on this demo.':'Enter the trip PIN supplied for this booking.';});
 let holdTimer=null,held=false;
 const sos=$('sosBtn');
 const start=()=>{held=false;holdTimer=setTimeout(()=>{held=true;$('sosStatus').textContent='SOS request not sent: authenticated control-centre connection is not configured.';},1500);};
 const stop=()=>{clearTimeout(holdTimer);if(!held)$('sosStatus').textContent='Press and hold for 1.5 seconds to request assistance.';};
 sos.addEventListener('pointerdown',start);sos.addEventListener('pointerup',stop);sos.addEventListener('pointerleave',stop);sos.addEventListener('pointercancel',stop);
 if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
})();