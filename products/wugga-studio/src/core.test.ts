import assert from 'node:assert/strict';
import { buildWuggaProductionPlan, validateWuggaEpisode, type WuggaEpisode } from './core';

const sample: WuggaEpisode = {
  id: 'pilot-001',
  title: 'The Missing Remote',
  logline: 'Wugga is convinced the television remote has been stolen, although it is in plain sight.',
  targetDurationSeconds: 75,
  characters: [
    { id: 'wugga', name: 'Wugga', role: 'central character', voiceRights: 'consented', designStatus: 'approved' },
    { id: 'friend', name: 'Friend', role: 'straight-faced foil', voiceRights: 'consented', designStatus: 'approved' },
  ],
  scenes: [{
    id: 'living-room',
    title: 'The Investigation',
    location: 'A fictional living room',
    durationSeconds: 75,
    dialogue: [
      { id: 'line-1', characterId: 'wugga', text: 'Nobody move. The remote has vanished.', beat: 'setup' },
      { id: 'line-2', characterId: 'friend', text: 'You are holding it.', beat: 'punchline' },
    ],
  }],
};

assert.deepEqual(validateWuggaEpisode(sample), []);
const plan = buildWuggaProductionPlan(sample);
assert.equal(plan.estimatedDialogueLines, 2);
assert.equal(plan.estimatedDurationSeconds, 75);
assert.equal(plan.workQueue.find(task => task.id === 'animation')?.status, 'planned');
assert.equal(plan.release.publicLive, false);

const rightsPending = structuredClone(sample);
rightsPending.characters[0].voiceRights = 'unverified';
const rightsPlan = buildWuggaProductionPlan(rightsPending);
assert.equal(rightsPlan.workQueue.find(task => task.id === 'voice-recording')?.status, 'blocked');
assert.ok(validateWuggaEpisode(rightsPending).some(issue => issue.code === 'voice.rights.unverified'));

const invalid = structuredClone(sample);
invalid.scenes[0].dialogue[0].characterId = 'missing-character';
assert.ok(validateWuggaEpisode(invalid).some(issue => issue.code === 'dialogue.speaker.unknown'));
assert.throws(() => buildWuggaProductionPlan(invalid), /Invalid Wugga episode/);

const effects = structuredClone(sample);
effects.soundCues = [{ id: 'remote-pop', sceneId: 'living-room', kind: 'sound-effect', assetId: 'asset-pending-pop', startMs: 42000, endMs: 43000, gainDb: -6, fadeInMs: 0, fadeOutMs: 100, rights: 'original' }];
effects.visualCues = [{ id: 'reaction-freeze', sceneId: 'living-room', preset: 'reaction-freeze', startMs: 43000, endMs: 45500, intensity: 0.7 }];
assert.deepEqual(validateWuggaEpisode(effects), []);
const badEffect = structuredClone(effects);
badEffect.visualCues![0].endMs = 80000;
assert.ok(validateWuggaEpisode(badEffect).some(issue => issue.code === 'visual.cue.time.invalid'));

console.log('Wugga Studio core and effect-cue tests passed.');

import { getWuggaCharacterProfiles, validateWuggaCharacterProfiles } from './core';

const cast = getWuggaCharacterProfiles();
assert.equal(cast.length, 6);
assert.deepEqual(validateWuggaCharacterProfiles(), []);
assert.ok(cast.every(character => character.voiceProfile.language === 'South African Afrikaans-English mix'));
assert.ok(cast.every(character => character.voiceRights === 'unverified'));
const duplicateCast = [...cast, { ...cast[0] }];
assert.ok(validateWuggaCharacterProfiles(duplicateCast).some(issue => issue.code === 'profile.id.unique'));
cast[0].personality.push('test-only mutation');
assert.equal(getWuggaCharacterProfiles()[0].personality.includes('test-only mutation'), false);
