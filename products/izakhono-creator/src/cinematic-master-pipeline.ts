/**
 * Reusable cinematic master + audio orchestration contract.
 * Pure planning only: no provider calls, media downloads, billing or publication.
 */
export type MasterVideoShot = {
  sequence: number;
  shotId: string;
  assetId: string;
  durationSeconds: number;
  approved: boolean;
  evidence?: string;
};
export type AudioTrackKind = 'dialogue' | 'narration' | 'music' | 'ambience' | 'sfx';
export type MasterAudioTrack = {
  trackId: string; assetId: string; kind: AudioTrackKind;
  startSeconds: number; durationSeconds: number; gainDb: number;
  approved: boolean; rightsEvidence?: string; evidence?: string;
};
export type CinematicMasterInput = {
  projectId: string; fps: number; width: number; height: number;
  shots: MasterVideoShot[]; audioTracks: MasterAudioTrack[];
};
export type PipelineCheck = { id: string; passed: boolean; detail: string };
export type AudioProductionTask = {
  id: string; kind: 'dialogue' | 'music' | 'sound-design';
  requiredOutputs: AudioTrackKind[]; instruction: string; approvalRequired: true;
};
export type CinematicMasterPlan = {
  schema: 'izakhono.creator/master-pipeline-v1'; projectId: string; status: 'blocked' | 'ready';
  durationSeconds: number; fps: number; width: number; height: number;
  shots: MasterVideoShot[]; audioTracks: MasterAudioTrack[];
  checks: PipelineCheck[]; audioTasks: AudioProductionTask[];
  render: { outputFormat: 'mp4'; videoCodec: 'h264'; audioCodec: 'aac'; pixelFormat: 'yuv420p'; fastStart: true };
};
const validId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const round = (value: number) => Math.round(value * 1000) / 1000;
export function buildAudioProductionTasks(projectId: string): AudioProductionTask[] {
  if (!validId.test(projectId)) throw new Error('Invalid projectId.');
  return [
    { id: projectId + '_dialogue', kind: 'dialogue', requiredOutputs: ['dialogue', 'narration'], instruction: 'Create, record or attach approved character dialogue and narration. Preserve script timing, language, pronunciation, performance notes and consent/voice rights evidence.', approvalRequired: true },
    { id: projectId + '_music', kind: 'music', requiredOutputs: ['music'], instruction: 'Create or attach an original or properly licensed score. Supply a timed music stem, cue sheet, ownership/licence evidence and mix notes.', approvalRequired: true },
    { id: projectId + '_sound_design', kind: 'sound-design', requiredOutputs: ['ambience', 'sfx'], instruction: 'Create or attach scene-specific ambience and sound effects. Supply timed stems, source provenance and rights evidence for every third-party recording.', approvalRequired: true },
  ];
}
export function compileCinematicMaster(input: CinematicMasterInput): CinematicMasterPlan {
  if (!validId.test(input.projectId)) throw new Error('Invalid projectId.');
  if (!Number.isInteger(input.fps) || input.fps < 1 || input.fps > 120) throw new Error('fps must be an integer from 1 to 120.');
  if (!Number.isInteger(input.width) || !Number.isInteger(input.height) || input.width < 16 || input.height < 16) throw new Error('Invalid output dimensions.');
  const shots = [...input.shots].sort((a, b) => a.sequence - b.sequence);
  const audioTracks = [...input.audioTracks].sort((a, b) => a.startSeconds - b.startSeconds || a.trackId.localeCompare(b.trackId));
  const unique = (values: string[]) => new Set(values).size === values.length;
  const shotIdsValid = shots.every(s => Number.isInteger(s.sequence) && s.sequence >= 0 && validId.test(s.shotId) && validId.test(s.assetId) && Number.isFinite(s.durationSeconds) && s.durationSeconds > 0);
  const audioIdsValid = audioTracks.every(t => validId.test(t.trackId) && validId.test(t.assetId) && Number.isFinite(t.startSeconds) && t.startSeconds >= 0 && Number.isFinite(t.durationSeconds) && t.durationSeconds > 0 && Number.isFinite(t.gainDb) && t.gainDb >= -60 && t.gainDb <= 12);
  const durationSeconds = round(shots.reduce((sum, shot) => sum + shot.durationSeconds, 0));
  const audioCoverage = audioTracks.length > 0 && audioTracks.some(t => t.kind === 'dialogue' || t.kind === 'narration') && audioTracks.some(t => t.kind === 'music' || t.kind === 'ambience' || t.kind === 'sfx');
  const checks: PipelineCheck[] = [
    { id: 'shots-present', passed: shots.length > 0, detail: shots.length + ' shots supplied.' },
    { id: 'shot-identifiers-unique', passed: unique(shots.map(s => s.shotId)), detail: 'Every shot has a unique stable ID.' },
    { id: 'shot-sequence-unique', passed: unique(shots.map(s => String(s.sequence))), detail: 'Every shot has a unique explicit timeline sequence.' },
    { id: 'shot-durations-valid', passed: shotIdsValid, detail: 'Shot sequence, IDs and positive durations are valid.' },
    { id: 'shots-approved', passed: shots.length > 0 && shots.every(s => s.approved && Boolean(s.evidence?.trim())), detail: 'Every selected shot has approval and evidence.' },
    { id: 'audio-present', passed: audioTracks.length > 0, detail: audioTracks.length + ' timed audio stems supplied.' },
    { id: 'audio-identifiers-unique', passed: unique(audioTracks.map(t => t.trackId)), detail: 'Every audio stem has a unique stable ID.' },
    { id: 'audio-tracks-valid', passed: audioIdsValid, detail: 'Audio timing, gain and identifiers are valid.' },
    { id: 'audio-approved', passed: audioTracks.length > 0 && audioTracks.every(t => t.approved && Boolean(t.evidence?.trim())), detail: 'Every selected audio stem has approval and execution evidence.' },
    { id: 'audio-rights-cleared', passed: audioTracks.length > 0 && audioTracks.every(t => Boolean(t.rightsEvidence?.trim())), detail: 'Every audio stem has documented ownership, licence or consent evidence.' },
    { id: 'audio-layer-coverage', passed: audioCoverage, detail: 'Dialogue/narration and at least one music/ambience/effects layer are present.' },
    { id: 'audio-within-picture', passed: durationSeconds > 0 && audioTracks.every(t => t.startSeconds + t.durationSeconds <= durationSeconds + 0.05), detail: 'Audio stems fit within the selected picture duration.' },
  ];
  return {
    schema: 'izakhono.creator/master-pipeline-v1', projectId: input.projectId,
    status: checks.every(c => c.passed) ? 'ready' : 'blocked',
    durationSeconds, fps: input.fps, width: input.width, height: input.height,
    shots, audioTracks, checks, audioTasks: buildAudioProductionTasks(input.projectId),
    render: { outputFormat: 'mp4', videoCodec: 'h264', audioCodec: 'aac', pixelFormat: 'yuv420p', fastStart: true },
  };
}
/** Build worker-side FFmpeg argv. Worker writes the concat manifest and downloads approved assets. */
export function buildCinematicMasterFfmpegArgs(plan: CinematicMasterPlan, workspaceRoot = '/work/default'): string[] {
  if (plan.status !== 'ready') throw new Error('Master render is blocked until all picture, audio, approval and rights checks pass.');
  if (!workspaceRoot.startsWith('/work/') || workspaceRoot.includes('..') || !/^[a-zA-Z0-9_/-]+$/.test(workspaceRoot)) throw new Error('Invalid isolated master workspace path.');
  const args = ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', workspaceRoot + '/video.concat.txt'];
  for (const track of plan.audioTracks) args.push('-i', workspaceRoot + '/audio/' + track.assetId);
  const filters = ['[0:v]fps=' + plan.fps + ',scale=' + plan.width + ':' + plan.height + ':force_original_aspect_ratio=decrease,pad=' + plan.width + ':' + plan.height + ':(ow-iw)/2:(oh-ih)/2,setsar=1[vout]'];
  const labels: string[] = [];
  plan.audioTracks.forEach((track, index) => {
    const label = 'a' + index; const delayMs = Math.round(track.startSeconds * 1000);
    filters.push('[' + (index + 1) + ':a]atrim=duration=' + round(track.durationSeconds) + ',asetpts=PTS-STARTPTS,volume=' + track.gainDb + 'dB,adelay=' + delayMs + ':all=1[' + label + ']');
    labels.push('[' + label + ']');
  });
  filters.push(labels.join('') + 'amix=inputs=' + labels.length + ':duration=longest:dropout_transition=0:normalize=0,atrim=duration=' + plan.durationSeconds + ',asetpts=PTS-STARTPTS[aout]');
  args.push('-filter_complex', filters.join(';'), '-map', '[vout]', '-map', '[aout]', '-t', String(plan.durationSeconds),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', String(plan.fps),
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
    '-movflags', '+faststart', '-f', 'mp4', workspaceRoot + '/output/master.mp4');
  return args;
}


export function buildCinematicVideoConcatManifest(plan: CinematicMasterPlan, workspaceRoot = '/work/default'): string {
  if (plan.status !== 'ready') throw new Error('Cannot create a render manifest for a blocked master.');
  if (!workspaceRoot.startsWith('/work/') || workspaceRoot.includes('..') || !/^[a-zA-Z0-9_/-]+$/.test(workspaceRoot)) throw new Error('Invalid isolated master workspace path.');
  return plan.shots.map(shot => [
    "file '" + workspaceRoot + '/video/' + shot.assetId + ".mp4'",
    'duration ' + round(shot.durationSeconds),
  ].join('\n')).join('\n') + '\n';
}
