import assert from 'node:assert/strict';
import { buildWuggaProductionPlan, evaluateWuggaAnimation, validateWuggaEpisode, type WuggaEpisode, type WuggaAnimationKeyframe } from './core';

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

const storyboard = structuredClone(sample);
storyboard.scenes[0].shots = [{
  id: 'shot-001', sceneId: 'living-room', order: 0, title: 'Establishing wide',
  durationMs: 5000, framing: 'wide', cameraMovement: 'static',
  action: 'Wugga searches the sofa while Tash watches from the doorway.',
  placements: [
    { characterId: 'wugga', x: 35, y: 68, scale: 1, pose: 'thinking', expression: 'suspicious', facing: 'right' },
    { characterId: 'friend', x: 72, y: 68, scale: 0.9, pose: 'arms-crossed', expression: 'neutral', facing: 'left' },
  ],
  dialogueLineIds: ['line-1'], transition: 'cut',
}];
assert.deepEqual(validateWuggaEpisode(storyboard), []);
const badShot = structuredClone(storyboard);
badShot.scenes[0].shots![0].placements[0].x = 120;
assert.ok(validateWuggaEpisode(badShot).some(issue => issue.code === 'storyboard.placement.transform.invalid'));
const missingShotSpeaker = structuredClone(storyboard);
missingShotSpeaker.scenes[0].shots![0].dialogueLineIds = ['not-a-line'];
assert.ok(validateWuggaEpisode(missingShotSpeaker).some(issue => issue.code === 'storyboard.dialogue.unknown'));
const duplicateShot = structuredClone(storyboard);
duplicateShot.scenes[0].shots!.push({ ...duplicateShot.scenes[0].shots![0], order: 1 });
assert.ok(validateWuggaEpisode(duplicateShot).some(issue => issue.code === 'storyboard.shot.id.unique'));

const animated = structuredClone(storyboard);
animated.scenes[0].shots![0].keyframes = [
  { id: 'kf-1', characterId: 'wugga', timeMs: 0, x: 35, y: 68, scale: 1, rotation: 0, pose: 'thinking', expression: 'suspicious', mouth: 'closed', easing: 'ease-in-out' },
  { id: 'kf-2', characterId: 'wugga', timeMs: 2500, x: 48, y: 64, scale: 1.1, rotation: 4, pose: 'pointing', expression: 'confident', mouth: 'open', easing: 'ease-out' },
  { id: 'kf-3', characterId: 'wugga', timeMs: 5000, x: 55, y: 68, scale: 1, rotation: 0, pose: 'neutral', expression: 'surprised', mouth: 'round', easing: 'linear' },
];
assert.deepEqual(validateWuggaEpisode(animated), []);
const badKeyframe = structuredClone(animated);
badKeyframe.scenes[0].shots![0].keyframes![1].timeMs = 6000;
assert.ok(validateWuggaEpisode(badKeyframe).some(issue => issue.code === 'animation.keyframe.time.invalid'));
const duplicateKeyframe = structuredClone(animated);
duplicateKeyframe.scenes[0].shots![0].keyframes!.push({ ...duplicateKeyframe.scenes[0].shots![0].keyframes![0], id: 'kf-duplicate' });
assert.ok(validateWuggaEpisode(duplicateKeyframe).some(issue => issue.code === 'animation.keyframe.time.duplicate'));

const newPose = structuredClone(animated);
newPose.scenes[0].shots![0].keyframes![0].pose = 'waving';
assert.deepEqual(validateWuggaEpisode(newPose), []);

const motionFrames: WuggaAnimationKeyframe[] = [
  { id:'a', characterId:'wugga', timeMs:0, x:10, y:20, scale:1, rotation:0, pose:'neutral', expression:'neutral', mouth:'closed', easing:'linear' },
  { id:'b', characterId:'wugga', timeMs:1000, x:50, y:60, scale:2, rotation:90, pose:'waving', expression:'happy', mouth:'open', easing:'linear' },
];
assert.deepEqual(evaluateWuggaAnimation(motionFrames, 500), { timeMs:500, x:30, y:40, scale:1.5, rotation:45, pose:'waving', expression:'happy', mouth:'open' });
assert.equal(evaluateWuggaAnimation(motionFrames, -100)?.x, 10);
assert.equal(evaluateWuggaAnimation(motionFrames, 1200)?.x, 50);
assert.equal(evaluateWuggaAnimation([], 100), null);
const easedFrames = structuredClone(motionFrames);
easedFrames[0].easing = 'ease-in';
assert.equal(evaluateWuggaAnimation(easedFrames, 500)?.x, 20);
