import assert from 'node:assert/strict';
import { buildWuggaMixPlan, type WuggaAudioCue } from './sound';
const cues: WuggaAudioCue[] = [
 {id:'dialogue-1',kind:'dialogue',assetId:'voice-a',startMs:1000,endMs:3000,gainDb:0,fadeInMs:0,fadeOutMs:0,rights:'consented'},
 {id:'music-1',kind:'music',assetId:'theme-a',startMs:0,endMs:5000,gainDb:-18,fadeInMs:500,fadeOutMs:500,rights:'licensed',duckUnderDialogue:true},
 {id:'pop-1',kind:'sound-effect',assetId:'pop-a',startMs:3100,endMs:3400,gainDb:-4,fadeInMs:0,fadeOutMs:100,rights:'original'}
];
const mix=buildWuggaMixPlan(cues,5000);
assert.equal(mix.stems.dialogue.length,1);
assert.equal(mix.stems.music[0].duckUnderDialogue,true);
assert.equal(mix.issues.length,0);
assert.equal(mix.master.peakCeilingDb,-1);
const unsafe={...cues[1],duckUnderDialogue:false};
assert.ok(buildWuggaMixPlan([cues[0],unsafe],5000).issues.some(x=>x.code==='mix.dialogue.ducking'));
assert.ok(buildWuggaMixPlan([{...cues[2],rights:'unverified'}],5000).issues.some(x=>x.code==='cue.rights.unverified'));
assert.throws(()=>buildWuggaMixPlan(cues,0),/duration/);
console.log('Wugga sound timeline tests passed.');
