import assert from 'node:assert/strict';
import { buildAudioProductionTasks, buildCinematicMasterFfmpegArgs, buildCinematicVideoConcatManifest, compileCinematicMaster } from './cinematic-master-pipeline';

const shots = [
  { sequence: 2, shotId: 'shot_002', assetId: 'video_002', durationSeconds: 12, approved: true, evidence: 'approved-shot-2' },
  { sequence: 1, shotId: 'shot_001', assetId: 'video_001', durationSeconds: 18, approved: true, evidence: 'approved-shot-1' },
];
const audioTracks = [
  { trackId: 'music_001', assetId: 'music.wav', kind: 'music' as const, startSeconds: 0, durationSeconds: 30, gainDb: -12, approved: true, rightsEvidence: 'original composition agreement', evidence: 'music stem hash' },
  { trackId: 'dialogue_001', assetId: 'dialogue.wav', kind: 'dialogue' as const, startSeconds: 1.5, durationSeconds: 22, gainDb: -3, approved: true, rightsEvidence: 'performer consent record', evidence: 'dialogue stem hash' },
  { trackId: 'ambience_001', assetId: 'ambience.wav', kind: 'ambience' as const, startSeconds: 0, durationSeconds: 30, gainDb: -20, approved: true, rightsEvidence: 'recorded in-house', evidence: 'ambience stem hash' },
];
const plan = compileCinematicMaster({ projectId: 'faith-storm', fps: 30, width: 1080, height: 1920, shots, audioTracks });
assert.equal(plan.status, 'ready');
assert.equal(plan.durationSeconds, 30);
assert.deepEqual(plan.shots.map(s => s.sequence), [1, 2]);
assert.equal(plan.audioTasks.length, 3);
assert.deepEqual(buildAudioProductionTasks('faith-storm').map(task => task.kind), ['dialogue', 'music', 'sound-design']);

const manifest = buildCinematicVideoConcatManifest(plan);
assert.ok(manifest.indexOf("video_001.mp4") < manifest.indexOf("video_002.mp4"));
assert.ok(manifest.includes('duration 18'));
assert.ok(manifest.includes('duration 12'));
assert.equal(manifest.split('\n').filter(line => line.startsWith("file '")).length, 2);
assert.ok(!manifest.includes('\\n'));

const args = buildCinematicMasterFfmpegArgs(plan);
assert.ok(args.includes('/work/default/video.concat.txt'));
assert.ok(args.includes('/work/default/audio/dialogue.wav'));
assert.ok(args.includes('/work/default/audio/music.wav'));
assert.ok(args.includes('/work/default/audio/ambience.wav'));
assert.ok(args.includes('+faststart'));
assert.ok(args.includes('48000'));
const filter = args[args.indexOf('-filter_complex') + 1];
assert.ok(filter.includes('adelay=1500:all=1'));
assert.ok(filter.includes('amix=inputs=3'));
assert.ok(filter.includes('[vout]'));
assert.ok(filter.includes('[aout]'));

const missingRights = compileCinematicMaster({
  projectId: 'faith-storm', fps: 30, width: 1080, height: 1920,
  shots, audioTracks: audioTracks.map(track => track.trackId === 'music_001' ? { ...track, rightsEvidence: undefined } : track),
});
assert.equal(missingRights.status, 'blocked');
assert.equal(missingRights.checks.find(check => check.id === 'audio-rights-cleared')?.passed, false);
assert.throws(() => buildCinematicMasterFfmpegArgs(missingRights));
assert.throws(() => buildCinematicVideoConcatManifest(missingRights));

const missingDialogue = compileCinematicMaster({
  projectId: 'faith-storm', fps: 30, width: 1080, height: 1920,
  shots, audioTracks: audioTracks.filter(track => track.kind !== 'dialogue'),
});
assert.equal(missingDialogue.checks.find(check => check.id === 'audio-layer-coverage')?.passed, false);

const duplicateSequence = compileCinematicMaster({
  projectId: 'faith-storm', fps: 30, width: 1080, height: 1920,
  shots: [shots[0], { ...shots[1], sequence: 2 }], audioTracks,
});
assert.equal(duplicateSequence.checks.find(check => check.id === 'shot-sequence-unique')?.passed, false);

const unapproved = compileCinematicMaster({
  projectId: 'faith-storm', fps: 30, width: 1080, height: 1920,
  shots: shots.map(shot => ({ ...shot, approved: false })), audioTracks,
});
assert.equal(unapproved.status, 'blocked');

console.log('IZAKHONO Creator cinematic master and audio orchestration: PASS');
