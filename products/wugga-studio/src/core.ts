export type WuggaCharacter = {
  id: string;
  name: string;
  role: string;
  voiceRights: 'unverified' | 'consented' | 'licensed';
  designStatus: 'brief' | 'approved';
};

export type WuggaCharacterProfile = WuggaCharacter & {
  ageRange: string;
  background: string;
  personality: string[];
  voiceProfile: {
    performance: string;
    language: 'South African Afrikaans-English mix';
    switching: string;
    guardrail: string;
  };
  comedyEngine: string;
  emotionalNeed: string;
  growthArc: string;
  catchphrase: string;
  status: 'development-profile';
};

const characterProfiles: readonly WuggaCharacterProfile[] = [
  {
    id: 'wugga', name: 'Wugga', role: 'Protagonist; imaginative neighbourhood entrepreneur',
    voiceRights: 'unverified', designStatus: 'brief', ageRange: '24–30',
    background: 'Grew up in fictional Bergsig among extended family and neighbours; wants to build a bigger future without losing his community ties.',
    personality: ['imaginative', 'charming', 'optimistic', 'persuasive', 'stubborn', 'occasionally perceptive'],
    voiceProfile: { performance: 'Original lively adult male performance; conversational, expressive and quick to improvise.', language: 'South African Afrikaans-English mix', switching: 'Afrikaans may surface naturally when excited, frustrated or speaking intimately; no fixed percentage.', guardrail: 'Never turn accent, pronunciation or code-switching into the joke.' },
    comedyEngine: 'Confidently sells an unfinished plan, improvises around missing details and sometimes finds a real insight beneath the nonsense.',
    emotionalNeed: 'Wants to be taken seriously and to contribute something meaningful.',
    growthArc: 'Learns to pair ambition with research, honesty, patience, teamwork and delivery while keeping his inventive spark.',
    catchphrase: "Listen, I've got a plan!", status: 'development-profile',
  },
  {
    id: 'auntie-shirley', name: 'Auntie Shirley', role: 'Family anchor and neighbourhood truth-teller',
    voiceRights: 'unverified', designStatus: 'brief', ageRange: '50–65',
    background: 'Deeply connected to Bergsig through family, friendships and practical community involvement; her own ambitions and history remain to be developed.',
    personality: ['perceptive', 'independent', 'loving', 'decisive', 'humorous', 'boundary-setting'],
    voiceProfile: { performance: 'Original mature female performance; warm, grounded and precise, with expressive pauses.', language: 'South African Afrikaans-English mix', switching: 'Personal and effortless, varying with relationship and situation; quiet delivery can carry authority.', guardrail: 'Do not reduce her to a permanently loud, angry or scolding stereotype.' },
    comedyEngine: 'A look, pause or concise observation punctures an elaborate excuse.',
    emotionalNeed: 'Wants the community to thrive while retaining her independence and boundaries.',
    growthArc: 'Learns that protecting everyone can become controlling and makes room for others to learn.',
    catchphrase: "Don't come and tell me stories!", status: 'development-profile',
  },
  {
    id: 'tash', name: 'Tash', role: 'Ambitious realist; Wugga’s challenger and occasional collaborator',
    voiceRights: 'unverified', designStatus: 'brief', ageRange: '23–29',
    background: 'Has independent professional or entrepreneurial ambitions and a life beyond correcting Wugga; specific work and family history are story decisions still to be made.',
    personality: ['intelligent', 'observant', 'witty', 'competitive', 'independent', 'loyal'],
    voiceProfile: { performance: 'Original young adult female performance; quick, clear and dryly funny.', language: 'South African Afrikaans-English mix', switching: 'Flexible and character-specific; allow home, peer group and context to shape her choices.', guardrail: 'Avoid the generic “sassy sensible woman” voice or making her permanently right.' },
    comedyEngine: 'Asks the practical question everyone avoided, then occasionally overthinks a good opportunity.',
    emotionalNeed: 'Wants her ability and independence to be respected.',
    growthArc: 'Learns that collaboration is not surrender and that calculated risks can be worthwhile.',
    catchphrase: 'You actually thought that would work?', status: 'development-profile',
  },
  {
    id: 'uncle-gert', name: 'Uncle Gert', role: 'Storyteller and self-appointed expert',
    voiceRights: 'unverified', designStatus: 'brief', ageRange: '48–65',
    background: 'Has worked in different jobs or trades and knows many people; scripts must establish at least one genuine area of competence.',
    personality: ['charming', 'proud', 'sociable', 'resourceful', 'talkative', 'occasionally defensive'],
    voiceProfile: { performance: 'Original mature male performance; relaxed storyteller cadence, expressive pauses and warmth.', language: 'South African Afrikaans-English mix', switching: 'Natural and shaped by familiarity, emotion and audience; never performed as a thick-accent gag.', guardrail: 'Do not use exaggerated pronunciation or make his cultural identity a shorthand for foolishness.' },
    comedyEngine: 'A modest anecdote grows with every retelling; useful advice is mixed with overconfidence.',
    emotionalNeed: 'Wants to feel useful and valued by younger people.',
    growthArc: 'Learns that admitting uncertainty can earn more respect than pretending to know.',
    catchphrase: 'I know exactly how this works!', status: 'development-profile',
  },
  {
    id: 'jayden', name: 'Jayden', role: 'Teenage creative and digital-generation perspective',
    voiceRights: 'unverified', designStatus: 'brief', ageRange: '15–18',
    background: 'Interested in music, gaming, video and technology; his school, family, friendships and offline interests must be equally visible.',
    personality: ['curious', 'quick-thinking', 'playful', 'inventive', 'impatient', 'perceptive'],
    voiceProfile: { performance: 'Age-appropriate original teenage male performance; energetic and contemporary without chasing disposable slang.', language: 'South African Afrikaans-English mix', switching: 'Reflect his own family and peer environment; do not force fashionable expressions.', guardrail: 'Use appropriate performer consent and safeguarding; never imitate a real young person.' },
    comedyEngine: 'Applies a digital solution to a human problem, posts before checking, or unexpectedly solves a technical challenge.',
    emotionalNeed: 'Wants independence and to be heard by adults.',
    growthArc: 'Learns judgement, privacy, consent, patience and the value of face-to-face communication.',
    catchphrase: "It's literally an algorithm problem!", status: 'development-profile',
  },
  {
    id: 'boeta-frank', name: 'Boeta Frank', role: 'Skilled tradesperson and practical problem-solver',
    voiceRights: 'unverified', designStatus: 'brief', ageRange: '35–55',
    background: 'Runs a neighbourhood workshop and has earned trust through skilled practical work; the exact trade must remain consistent in scripts.',
    personality: ['capable', 'patient', 'observant', 'generous', 'quietly funny', 'firm when tested'],
    voiceProfile: { performance: 'Original adult male performance; warm, grounded and understated.', language: 'South African Afrikaans-English mix', switching: 'May use more Afrikaans in familiar workshop or family settings, without turning it into a gimmick.', guardrail: 'Avoid making his trade, class or accent a stereotype.' },
    comedyEngine: 'Repairs the physical mess left by others and delivers dry observations at exactly the right moment.',
    emotionalNeed: 'Wants his skill and care for the neighbourhood to be respected.',
    growthArc: 'Learns to delegate and teach rather than fixing every problem himself.',
    catchphrase: 'Who touched this thing?', status: 'development-profile',
  },
];

export function getWuggaCharacterProfiles(): WuggaCharacterProfile[] {
  return characterProfiles.map(profile => ({
    ...profile,
    personality: [...profile.personality],
    voiceProfile: { ...profile.voiceProfile },
  }));
}

export function validateWuggaCharacterProfiles(profiles: readonly WuggaCharacterProfile[] = characterProfiles): WuggaIssue[] {
  const issues: WuggaIssue[] = [];
  const ids = new Set<string>();
  for (const [index, profile] of profiles.entries()) {
    const path = `profiles[${index}]`;
    if (!profile.id.trim() || ids.has(profile.id)) {
      issues.push({ code: 'profile.id.unique', path: `${path}.id`, message: 'Character profile ids must be present and unique.', severity: 'error' });
    }
    ids.add(profile.id);
    if (!profile.name.trim() || !profile.role.trim() || !profile.background.trim() || !profile.comedyEngine.trim() || !profile.growthArc.trim()) {
      issues.push({ code: 'profile.fields.required', path, message: 'Each profile needs a name, role, background, comedy engine and growth arc.', severity: 'error' });
    }
    if (profile.voiceProfile.language !== 'South African Afrikaans-English mix' || !profile.voiceProfile.guardrail.trim()) {
      issues.push({ code: 'profile.voice.direction', path: `${path}.voiceProfile`, message: 'Every principal profile must preserve the show language and its anti-caricature guardrail.', severity: 'error' });
    }
    if (profile.voiceRights !== 'unverified' && profile.voiceRights !== 'consented' && profile.voiceRights !== 'licensed') {
      issues.push({ code: 'profile.voice.rights', path: `${path}.voiceRights`, message: 'Voice rights must use a supported status.', severity: 'error' });
    }
  }
  return issues;
}

export type WuggaDialogue = {
  id: string;
  characterId: string;
  text: string;
  beat?: 'setup' | 'punchline' | 'reaction' | 'tag';
};

export type WuggaCameraFraming = 'wide' | 'medium' | 'close-up' | 'extreme-close-up' | 'over-shoulder';
export type WuggaCameraMovement = 'static' | 'pan-left' | 'pan-right' | 'push-in' | 'pull-out' | 'tilt-up' | 'tilt-down';
export type WuggaCharacterPose = 'neutral' | 'thinking' | 'pointing' | 'arms-crossed' | 'hands-on-hips' | 'leaning' | 'running' | 'startled' | 'slumped' | 'waving' | 'laughing' | 'sitting' | 'talking';
export type WuggaCharacterExpression = 'neutral' | 'suspicious' | 'surprised' | 'embarrassed' | 'happy' | 'frustrated' | 'confident' | 'confused';
export type WuggaShotPlacement = { characterId: string; x: number; y: number; scale: number; pose: WuggaCharacterPose; expression: WuggaCharacterExpression; facing: 'left' | 'right' };
export type WuggaMouthShape = 'closed' | 'open' | 'wide' | 'smile' | 'round' | 'teeth';
export type WuggaAnimationKeyframe = {
  id: string;
  characterId: string;
  timeMs: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  pose: WuggaCharacterPose;
  expression: WuggaCharacterExpression;
  mouth: WuggaMouthShape;
  easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold';
};

export type WuggaAnimationState = Pick<WuggaAnimationKeyframe, 'timeMs' | 'x' | 'y' | 'scale' | 'rotation' | 'pose' | 'expression' | 'mouth'>;
export function evaluateWuggaAnimation(frames: readonly WuggaAnimationKeyframe[], timeMs: number): WuggaAnimationState | null {
  if (!frames.length || !Number.isFinite(timeMs)) return null;
  const ordered = [...frames].sort((a, b) => a.timeMs - b.timeMs);
  const first = ordered[0], last = ordered[ordered.length - 1];
  if (timeMs <= first.timeMs) return { timeMs:first.timeMs, x:first.x, y:first.y, scale:first.scale, rotation:first.rotation, pose:first.pose, expression:first.expression, mouth:first.mouth };
  if (timeMs >= last.timeMs) return { timeMs:last.timeMs, x:last.x, y:last.y, scale:last.scale, rotation:last.rotation, pose:last.pose, expression:last.expression, mouth:last.mouth };
  let index = 0;
  while (index < ordered.length - 1 && ordered[index + 1].timeMs < timeMs) index++;
  const a = ordered[index], b = ordered[index + 1], span = b.timeMs - a.timeMs;
  const raw = span <= 0 ? 1 : (timeMs - a.timeMs) / span;
  let t = raw;
  switch (a.easing) {
    case 'ease-in': t = raw * raw; break;
    case 'ease-out': t = 1 - (1 - raw) * (1 - raw); break;
    case 'ease-in-out': t = raw < .5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2; break;
    case 'hold': t = 0; break;
    default: break;
  }
  const discrete = raw < .5 ? a : b;
  const mix = (from:number,to:number) => from + (to - from) * t;
  return { timeMs, x:mix(a.x,b.x), y:mix(a.y,b.y), scale:mix(a.scale,b.scale), rotation:mix(a.rotation,b.rotation), pose:discrete.pose, expression:discrete.expression, mouth:discrete.mouth };
}

export type WuggaShot = {
  id: string;
  sceneId: string;
  order: number;
  title: string;
  durationMs: number;
  framing: WuggaCameraFraming;
  cameraMovement: WuggaCameraMovement;
  action: string;
  placements: WuggaShotPlacement[];
  dialogueLineIds: string[];
  transition: 'cut' | 'dissolve' | 'wipe' | 'hold';
  keyframes?: WuggaAnimationKeyframe[];
};

export type WuggaScene = {
  id: string;
  title: string;
  location: string;
  durationSeconds: number;
  dialogue: WuggaDialogue[];
  shots?: WuggaShot[];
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
  const shotIds = new Set<string>();
  for (const [sceneIndex, scene] of (input.scenes ?? []).entries()) {
    const lineIds = new Set((scene.dialogue ?? []).map(line => line.id));
    for (const [shotIndex, shot] of (scene.shots ?? []).entries()) {
      const path = `scenes[${sceneIndex}].shots[${shotIndex}]`;
      if (!text(shot.id, 80) || shotIds.has(shot.id)) issues.push({ code: 'storyboard.shot.id.unique', path: `${path}.id`, message: 'Storyboard shot ids must be present and unique across the episode.', severity: 'error' });
      shotIds.add(shot.id);
      if (shot.sceneId !== scene.id) issues.push({ code: 'storyboard.shot.scene.mismatch', path: `${path}.sceneId`, message: 'Shot must belong to its containing scene.', severity: 'error' });
      if (!Number.isInteger(shot.order) || shot.order < 0) issues.push({ code: 'storyboard.shot.order.invalid', path: `${path}.order`, message: 'Shot order must be a non-negative integer.', severity: 'error' });
      if (!text(shot.title, 120) || !text(shot.action, 1000)) issues.push({ code: 'storyboard.shot.details.required', path, message: 'Each shot needs a title and an action description.', severity: 'error' });
      if (!Number.isInteger(shot.durationMs) || shot.durationMs < 250 || shot.durationMs > scene.durationSeconds * 1000) issues.push({ code: 'storyboard.shot.duration.invalid', path: `${path}.durationMs`, message: 'Shot duration must be at least 250ms and fit within its scene.', severity: 'error' });
      const placementIds = new Set<string>();
      for (const [placementIndex, placement] of (shot.placements ?? []).entries()) {
        const placementPath = `${path}.placements[${placementIndex}]`;
        if (!characterIds.has(placement.characterId)) issues.push({ code: 'storyboard.placement.character.unknown', path: `${placementPath}.characterId`, message: 'Shot placement must reference a character in this episode.', severity: 'error' });
        if (placementIds.has(placement.characterId)) issues.push({ code: 'storyboard.placement.character.duplicate', path: placementPath, message: 'A character can appear only once in a shot placement list.', severity: 'error' });
        placementIds.add(placement.characterId);
        if (![placement.x, placement.y, placement.scale].every(Number.isFinite) || placement.x < 0 || placement.x > 100 || placement.y < 0 || placement.y > 100 || placement.scale < 0.1 || placement.scale > 3) issues.push({ code: 'storyboard.placement.transform.invalid', path: placementPath, message: 'Character position must be 0–100% and scale must be between 0.1 and 3.', severity: 'error' });
      }
      const keyframeIds = new Set<string>();
      const keyframeTimes = new Set<string>();
      for (const [keyframeIndex, keyframe] of (shot.keyframes ?? []).entries()) {
        const keyPath = `${path}.keyframes[${keyframeIndex}]`;
        const timeKey = `${keyframe.characterId}:${keyframe.timeMs}`;
        if (!text(keyframe.id, 80) || keyframeIds.has(keyframe.id)) issues.push({ code: 'animation.keyframe.id.unique', path: `${keyPath}.id`, message: 'Animation keyframe ids must be present and unique within a shot.', severity: 'error' });
        keyframeIds.add(keyframe.id);
        if (!characterIds.has(keyframe.characterId)) issues.push({ code: 'animation.keyframe.character.unknown', path: `${keyPath}.characterId`, message: 'Animation keyframes must reference a character in this episode.', severity: 'error' });
        if (!Number.isInteger(keyframe.timeMs) || keyframe.timeMs < 0 || keyframe.timeMs > shot.durationMs) issues.push({ code: 'animation.keyframe.time.invalid', path: `${keyPath}.timeMs`, message: 'Keyframe time must fit within the shot duration.', severity: 'error' });
        if (keyframeTimes.has(timeKey)) issues.push({ code: 'animation.keyframe.time.duplicate', path: keyPath, message: 'A character cannot have two keyframes at the same time in one shot.', severity: 'error' });
        keyframeTimes.add(timeKey);
        if (![keyframe.x,keyframe.y,keyframe.scale,keyframe.rotation].every(Number.isFinite) || keyframe.x < 0 || keyframe.x > 100 || keyframe.y < 0 || keyframe.y > 100 || keyframe.scale < 0.1 || keyframe.scale > 3 || keyframe.rotation < -360 || keyframe.rotation > 360) issues.push({ code: 'animation.keyframe.transform.invalid', path: keyPath, message: 'Keyframe position, scale or rotation is outside supported bounds.', severity: 'error' });
      }
      for (const lineId of shot.dialogueLineIds ?? []) if (!lineIds.has(lineId)) issues.push({ code: 'storyboard.dialogue.unknown', path: `${path}.dialogueLineIds`, message: 'Shot dialogue references a line that is not in its scene.', severity: 'error' });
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
