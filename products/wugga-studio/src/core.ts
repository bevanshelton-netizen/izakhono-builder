export type WuggaCharacter = {
  id: string;
  name: string;
  role: string;
  voiceRights: 'unverified' | 'consented' | 'licensed';
  designStatus: 'brief' | 'approved';
};

export type WuggaDialogue = {
  id: string;
  characterId: string;
  text: string;
  beat?: 'setup' | 'punchline' | 'reaction' | 'tag';
};

export type WuggaScene = {
  id: string;
  title: string;
  location: string;
  durationSeconds: number;
  dialogue: WuggaDialogue[];
};

export type WuggaSoundCue = { id: string; sceneId: string; kind: 'foley' | 'sound-effect' | 'music' | 'ambience'; assetId: string; startMs: number; endMs: number; gainDb: number; fadeInMs: number; fadeOutMs: number; rights: 'unverified' | 'original' | 'licensed' | 'consented'; duckUnderDialogue?: boolean };

export type WuggaVisualCue = { id: string; sceneId: string; preset: 'squash-stretch' | 'anticipation' | 'overshoot' | 'smear-frame' | 'impact-hold' | 'reaction-freeze' | 'camera-shake' | 'speed-lines' | 'dust-puff' | 'stars' | 'motion-trail'; startMs: number; endMs: number; intensity: number };

export type WuggaEpisode = {
  id: string;
  title: string;
  logline: string;
  characters: WuggaCharacter[];
  scenes: WuggaScene[];
  targetDurationSeconds: number;
  soundCues?: WuggaSoundCue[];
  visualCues?: WuggaVisualCue[];
};

export type WuggaIssue = {
  code: string;
  path: string;
  message: string;
  severity: 'error' | 'warning';
};

export type WuggaProductionPlan = {
  schema: 'izakhono.wugga.production-plan.v1';
  episodeId: string;
  title: string;
  estimatedDialogueLines: number;
  estimatedDurationSeconds: number;
  sceneOrder: string[];
  workQueue: Array<{ id: string; stage: string; dependsOn: string[]; status: 'planned' | 'blocked' }>;
  release: { publicLive: false; approvalRequired: true };
};

const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function validateWuggaEpisode(input: WuggaEpisode): WuggaIssue[] {
  const issues: WuggaIssue[] = [];
  if (!text(input.id, 80)) issues.push({ code: 'episode.id.required', path: 'id', message: 'Episode id is required.', severity: 'error' });
  if (!text(input.title, 120)) issues.push({ code: 'episode.title.required', path: 'title', message: 'Episode title is required.', severity: 'error' });
  if (!text(input.logline, 500)) issues.push({ code: 'episode.logline.required', path: 'logline', message: 'A short episode premise is required.', severity: 'error' });
  if (!Array.isArray(input.characters) || input.characters.length < 1 || input.characters.length > 8) {
    issues.push({ code: 'characters.count', path: 'characters', message: 'An episode needs between 1 and 8 original characters.', severity: 'error' });
  }
  if (!Array.isArray(input.scenes) || input.scenes.length < 1 || input.scenes.length > 12) {
    issues.push({ code: 'scenes.count', path: 'scenes', message: 'An episode needs between 1 and 12 scenes.', severity: 'error' });
  }
  if (!Number.isFinite(input.targetDurationSeconds) || input.targetDurationSeconds < 15 || input.targetDurationSeconds > 1800) {
    issues.push({ code: 'duration.range', path: 'targetDurationSeconds', message: 'Target duration must be between 15 seconds and 30 minutes.', severity: 'error' });
  }

  const characterIds = new Set<string>();
  for (const [index, character] of (input.characters ?? []).entries()) {
    if (!text(character.id, 80) || characterIds.has(character.id)) issues.push({ code: 'character.id.unique', path: `characters[${index}].id`, message: 'Character ids must be present and unique.', severity: 'error' });
    characterIds.add(character.id);
    if (!text(character.name, 80)) issues.push({ code: 'character.name.required', path: `characters[${index}].name`, message: 'Character name is required.', severity: 'error' });
    if (character.voiceRights === 'unverified') issues.push({ code: 'voice.rights.unverified', path: `characters[${index}].voiceRights`, message: 'Voice rights or consent must be verified before recording or generation.', severity: 'warning' });
    if (character.designStatus !== 'approved') issues.push({ code: 'character.design.pending', path: `characters[${index}].designStatus`, message: 'Character design needs approval before final animation.', severity: 'warning' });
  }

  const sceneIds = new Set<string>();
  for (const [sceneIndex, scene] of (input.scenes ?? []).entries()) {
    if (!text(scene.id, 80) || sceneIds.has(scene.id)) issues.push({ code: 'scene.id.unique', path: `scenes[${sceneIndex}].id`, message: 'Scene ids must be present and unique.', severity: 'error' });
    sceneIds.add(scene.id);
    if (!text(scene.title, 120) || !text(scene.location, 160)) issues.push({ code: 'scene.details.required', path: `scenes[${sceneIndex}]`, message: 'Each scene needs a title and location.', severity: 'error' });
    if (!Number.isFinite(scene.durationSeconds) || scene.durationSeconds <= 0 || scene.durationSeconds > 900) issues.push({ code: 'scene.duration.invalid', path: `scenes[${sceneIndex}].durationSeconds`, message: 'Scene duration must be between 1 and 900 seconds.', severity: 'error' });
    for (const [lineIndex, line] of (scene.dialogue ?? []).entries()) {
      if (!characterIds.has(line.characterId)) issues.push({ code: 'dialogue.speaker.unknown', path: `scenes[${sceneIndex}].dialogue[${lineIndex}].characterId`, message: 'Dialogue must reference a character in this episode.', severity: 'error' });
      if (!text(line.text, 2000)) issues.push({ code: 'dialogue.text.required', path: `scenes[${sceneIndex}].dialogue[${lineIndex}].text`, message: 'Dialogue text cannot be empty.', severity: 'error' });
    }
  }
  const knownScenes = new Set((input.scenes ?? []).map(scene => scene.id));
  const cueIds = new Set<string>();
  for (const [index, cue] of (input.soundCues ?? []).entries()) {
    const path = `soundCues[${index}]`;
    if (!cue.id || cueIds.has(cue.id)) issues.push({ code: 'sound.cue.id.unique', path: `${path}.id`, message: 'Sound cue ids must be present and unique across the episode.', severity: 'error' });
    cueIds.add(cue.id);
    if (!knownScenes.has(cue.sceneId)) issues.push({ code: 'sound.cue.scene.unknown', path: `${path}.sceneId`, message: 'Sound cue must reference a scene in this episode.', severity: 'error' });
    const scene = (input.scenes ?? []).find(item => item.id === cue.sceneId);
    const maxMs = (scene?.durationSeconds ?? 0) * 1000;
    if (!Number.isFinite(cue.startMs) || !Number.isFinite(cue.endMs) || cue.startMs < 0 || cue.endMs <= cue.startMs || cue.endMs > maxMs) issues.push({ code: 'sound.cue.time.invalid', path, message: 'Sound cue timing must fit inside its scene.', severity: 'error' });
    if (!Number.isFinite(cue.gainDb) || cue.gainDb < -60 || cue.gainDb > 12 || cue.fadeInMs < 0 || cue.fadeOutMs < 0 || cue.fadeInMs + cue.fadeOutMs > cue.endMs - cue.startMs) issues.push({ code: 'sound.cue.mix.invalid', path, message: 'Sound cue gain or fade settings are outside supported limits.', severity: 'error' });
    if (cue.rights === 'unverified') issues.push({ code: 'sound.cue.rights.unverified', path: `${path}.rights`, message: 'Sound asset rights must be verified before release.', severity: 'warning' });
  }
  const visualIds = new Set<string>();
  for (const [index, cue] of (input.visualCues ?? []).entries()) {
    const path = `visualCues[${index}]`;
    if (!cue.id || visualIds.has(cue.id)) issues.push({ code: 'visual.cue.id.unique', path: `${path}.id`, message: 'Visual cue ids must be present and unique.', severity: 'error' });
    visualIds.add(cue.id);
    if (!knownScenes.has(cue.sceneId)) issues.push({ code: 'visual.cue.scene.unknown', path: `${path}.sceneId`, message: 'Visual cue must reference a scene in this episode.', severity: 'error' });
    const scene = (input.scenes ?? []).find(item => item.id === cue.sceneId);
    if (!Number.isFinite(cue.startMs) || !Number.isFinite(cue.endMs) || cue.startMs < 0 || cue.endMs <= cue.startMs || cue.endMs > (scene?.durationSeconds ?? 0) * 1000) issues.push({ code: 'visual.cue.time.invalid', path, message: 'Visual effect timing must fit inside its scene.', severity: 'error' });
    if (!Number.isFinite(cue.intensity) || cue.intensity < 0 || cue.intensity > 1) issues.push({ code: 'visual.cue.intensity.invalid', path: `${path}.intensity`, message: 'Visual effect intensity must be between 0 and 1.', severity: 'error' });
  }
  return issues;
}

export function buildWuggaProductionPlan(episode: WuggaEpisode): WuggaProductionPlan {
  const issues = validateWuggaEpisode(episode);
  if (issues.some(issue => issue.severity === 'error')) throw new Error(`Invalid Wugga episode: ${issues.filter(issue => issue.severity === 'error').map(issue => issue.code).join(', ')}`);
  const lineCount = episode.scenes.reduce((sum, scene) => sum + scene.dialogue.length, 0);
  const voiceReady = episode.characters.every(character => character.voiceRights !== 'unverified');
  const designReady = episode.characters.every(character => character.designStatus === 'approved');
  const tasks = [
    { id: 'script-lock', stage: 'script', dependsOn: [], status: 'planned' as const },
    { id: 'character-approval', stage: 'character-design', dependsOn: ['script-lock'], status: designReady ? 'planned' as const : 'blocked' as const },
    { id: 'voice-recording', stage: 'voice', dependsOn: ['script-lock'], status: voiceReady ? 'planned' as const : 'blocked' as const },
    { id: 'storyboard', stage: 'storyboard', dependsOn: ['script-lock', 'character-approval'], status: designReady ? 'planned' as const : 'blocked' as const },
    { id: 'animation', stage: '2d-animation', dependsOn: ['storyboard', 'voice-recording'], status: designReady && voiceReady ? 'planned' as const : 'blocked' as const },
    { id: 'lip-sync-and-sound', stage: 'lip-sync-sound', dependsOn: ['animation', 'voice-recording'], status: designReady && voiceReady ? 'planned' as const : 'blocked' as const },
    { id: 'render-and-quality', stage: 'render-qa', dependsOn: ['lip-sync-and-sound'], status: designReady && voiceReady ? 'planned' as const : 'blocked' as const },
    { id: 'owner-release-approval', stage: 'release-approval', dependsOn: ['render-and-quality'], status: 'blocked' as const },
  ];
  return {
    schema: 'izakhono.wugga.production-plan.v1',
    episodeId: episode.id,
    title: episode.title,
    estimatedDialogueLines: lineCount,
    estimatedDurationSeconds: episode.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0),
    sceneOrder: episode.scenes.map(scene => scene.id),
    workQueue: tasks,
    release: { publicLive: false, approvalRequired: true },
  };
}
