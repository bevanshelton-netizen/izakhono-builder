import assert from 'node:assert/strict';
import { compileMasterPlanFromProductionGraph } from './cinematic-master-graph-adapter';
import type { CinematicProduction } from './cinematic-production-graph';

const production: CinematicProduction = {
  schema: 'izakhono.cinematic/production-v1',
  id: 'faith-storm',
  title: 'Cape Town: Faith Beyond the Storm',
  brief: 'Flagship African cinematic production',
  status: 'in_progress',
  format: 'film',
  publicLive: false,
  characters: [], locations: [], props: [], references: [],
  scenes: [{
    id: 'scene-1', sequence: 1, title: 'Opening', synopsis: 'Opening scene',
    locationId: 'location-1', characterIds: [], propIds: [], timeOfDay: 'day',
    emotionalBeat: 'hope', estimatedDurationSeconds: 20, continuityNotes: [],
  }],
  shots: [{
    id: 'shot-1', sceneId: 'scene-1', sequence: 1, purpose: 'Establishing shot',
    action: 'Cape Town skyline', shotSize: 'wide', cameraAngle: 'eye-level',
    lensIntent: 'natural', cameraMove: 'static', focusIntent: 'deep focus',
    lightingIntent: 'natural daylight', durationSeconds: 20, aspectRatio: '9:16',
    characterIds: [], propIds: [], referenceIds: [], dependsOnShotIds: [], continuityLocks: [],
  }],
  assets: [
    { id: 'video-1', kind: 'video', status: 'completed', source: 'edited', role: 'shot_video',
      sceneId: 'scene-1', shotId: 'shot-1', createdByTaskId: 'task-video', storageKey: 'projects/faith-storm/shots/video-1.mp4',
      contentHash: 'a'.repeat(64), parentAssetIds: [],
      provenance: { createdAt: '2026-11-29T00:00:00.000Z', licence: 'Owned footage', consentRecordIds: [] } },
    { id: 'dialogue-1', kind: 'audio', status: 'completed', source: 'user', role: 'voiceover',
      createdByTaskId: 'task-dialogue', storageKey: 'projects/faith-storm/audio/dialogue.wav',
      contentHash: 'b'.repeat(64), parentAssetIds: [],
      provenance: { createdAt: '2026-11-29T00:00:00.000Z', licence: 'Performer release', consentRecordIds: ['consent-performer-1'] } },
    { id: 'music-1', kind: 'audio', status: 'completed', source: 'edited', role: 'music',
      createdByTaskId: 'task-music', storageKey: 'projects/faith-storm/audio/music.wav',
      contentHash: 'c'.repeat(64), parentAssetIds: [],
      provenance: { createdAt: '2026-11-29T00:00:00.000Z', licence: 'Original score agreement', consentRecordIds: ['music-rights-1'] } },
  ],
  tasks: [
    { id: 'task-video', kind: 'video_generation', status: 'completed', dependsOnTaskIds: [], inputAssetIds: [], outputAssetIds: ['video-1'], shotId: 'shot-1', attempts: 1, evidence: 'video review approved' },
    { id: 'task-dialogue', kind: 'audio_generation', status: 'completed', dependsOnTaskIds: [], inputAssetIds: [], outputAssetIds: ['dialogue-1'], attempts: 1, evidence: 'dialogue reviewed' },
    { id: 'task-music', kind: 'audio_generation', status: 'completed', dependsOnTaskIds: [], inputAssetIds: [], outputAssetIds: ['music-1'], attempts: 1, evidence: 'score reviewed' },
  ],
  approvals: [{ id: 'generation-approval', gate: 'generation', status: 'approved', approverId: 'producer-1', decidedAt: '2026-11-29T08:00:00.000Z' }],
  metadata: { createdAt: '2026-11-29T00:00:00.000Z', updatedAt: '2026-11-29T08:00:00.000Z', ownerId: 'owner-1', tags: [], version: 1 },
};

const profile = {
  fps: 30, width: 1080, height: 1920,
  audioTracks: [
    { trackId: 'dialogue-track', assetId: 'dialogue-1', kind: 'dialogue' as const, startSeconds: 0, durationSeconds: 18, gainDb: -3 },
    { trackId: 'music-track', assetId: 'music-1', kind: 'music' as const, startSeconds: 0, durationSeconds: 20, gainDb: -12 },
  ],
};
const ready = compileMasterPlanFromProductionGraph(production, profile);
assert.equal(ready.status, 'ready');
assert.equal(ready.shots[0].assetId, 'video-1');
assert.equal(ready.audioTracks.length, 2);
assert.equal(ready.width, 1080);

const noGenerationApproval = compileMasterPlanFromProductionGraph({
  ...production, approvals: [],
}, profile);
assert.equal(noGenerationApproval.status, 'blocked');
assert.equal(noGenerationApproval.checks.find(check => check.id === 'shots-approved')?.passed, false);

const missingAudioRights = compileMasterPlanFromProductionGraph({
  ...production,
  assets: production.assets.map(asset => asset.id === 'music-1'
    ? { ...asset, provenance: { ...asset.provenance, consentRecordIds: [] } }
    : asset),
}, profile);
assert.equal(missingAudioRights.status, 'blocked');
assert.equal(missingAudioRights.checks.find(check => check.id === 'audio-rights-cleared')?.passed, false);

const missingStoredShot = compileMasterPlanFromProductionGraph({
  ...production,
  assets: production.assets.map(asset => asset.id === 'video-1' ? { ...asset, storageKey: undefined } : asset),
}, profile);
assert.equal(missingStoredShot.status, 'blocked');


const ambiguousShotAssets = compileMasterPlanFromProductionGraph({
  ...production,
  assets: [...production.assets, {
    ...production.assets[0],
    id: 'video-1-alternate',
    storageKey: 'projects/faith-storm/shots/video-1-alternate.mp4',
  }],
}, profile);
assert.equal(ambiguousShotAssets.status, 'blocked', 'multiple unselected takes for one shot must not be guessed');

console.log('IZAKHONO canonical graph to cinematic master adapter: PASS');
