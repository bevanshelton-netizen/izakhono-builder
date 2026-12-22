export type WuggaAudioKind = 'dialogue' | 'foley' | 'sound-effect' | 'music' | 'ambience';
export type WuggaAudioCue = {
  id: string;
  kind: WuggaAudioKind;
  assetId: string;
  startMs: number;
  endMs: number;
  gainDb: number;
  fadeInMs: number;
  fadeOutMs: number;
  characterId?: string;
  rights: 'unverified' | 'original' | 'licensed' | 'consented';
  duckUnderDialogue?: boolean;
};
export type WuggaMixIssue = { code: string; cueId?: string; message: string; severity: 'error' | 'warning' };
export type WuggaMixPlan = {
  durationMs: number;
  stems: Record<WuggaAudioKind, WuggaAudioCue[]>;
  issues: WuggaMixIssue[];
  master: { format: 'stereo'; sampleRate: 48000; peakCeilingDb: -1; dialoguePriority: true };
};
const kinds: WuggaAudioKind[] = ['dialogue','foley','sound-effect','music','ambience'];
export function buildWuggaMixPlan(cues: WuggaAudioCue[], durationMs: number): WuggaMixPlan {
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('Mix duration must be positive.');
  const issues: WuggaMixIssue[] = [];
  const ids = new Set<string>();
  const stems: Record<WuggaAudioKind, WuggaAudioCue[]> = { dialogue: [], foley: [], 'sound-effect': [], music: [], ambience: [] };
  for (const cue of cues) {
    if (!cue.id || ids.has(cue.id)) issues.push({ code: 'cue.id.unique', cueId: cue.id, message: 'Audio cue ids must be present and unique.', severity: 'error' });
    ids.add(cue.id);
    if (!cue.assetId) issues.push({ code: 'cue.asset.required', cueId: cue.id, message: 'Audio cue needs a media asset.', severity: 'error' });
    if (!Number.isFinite(cue.startMs) || !Number.isFinite(cue.endMs) || cue.startMs < 0 || cue.endMs <= cue.startMs || cue.endMs > durationMs) issues.push({ code: 'cue.time.invalid', cueId: cue.id, message: 'Audio cue timing must fit inside the episode.', severity: 'error' });
    if (!Number.isFinite(cue.gainDb) || cue.gainDb < -60 || cue.gainDb > 12) issues.push({ code: 'cue.gain.range', cueId: cue.id, message: 'Cue gain must be between -60 dB and +12 dB.', severity: 'error' });
    if (cue.fadeInMs < 0 || cue.fadeOutMs < 0 || cue.fadeInMs + cue.fadeOutMs > cue.endMs - cue.startMs) issues.push({ code: 'cue.fade.invalid', cueId: cue.id, message: 'Fade durations cannot exceed the cue duration.', severity: 'error' });
    if (cue.rights === 'unverified') issues.push({ code: 'cue.rights.unverified', cueId: cue.id, message: 'Confirm rights or consent before using this audio in a release.', severity: 'warning' });
    if (!kinds.includes(cue.kind)) issues.push({ code: 'cue.kind.invalid', cueId: cue.id, message: 'Unsupported audio stem.', severity: 'error' });
    else stems[cue.kind].push(cue);
  }
  const dialogue = stems.dialogue;
  for (const cue of [...stems.music, ...stems.ambience]) {
    if (dialogue.some(line => cue.startMs < line.endMs && cue.endMs > line.startMs) && !cue.duckUnderDialogue) {
      issues.push({ code: 'mix.dialogue.ducking', cueId: cue.id, message: 'Music or ambience overlaps dialogue without dialogue ducking enabled.', severity: 'warning' });
    }
  }
  return { durationMs, stems, issues, master: { format: 'stereo', sampleRate: 48000, peakCeilingDb: -1, dialoguePriority: true } };
}
