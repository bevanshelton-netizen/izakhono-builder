import type { WuggaSoundCue, WuggaVisualCue } from './core';
import { buildWuggaMixPlan, type WuggaMixPlan } from './sound';

export type WuggaEffectTimeline = {
  schema: 'izakhono.wugga.effects-timeline.v1';
  sceneId: string;
  durationMs: number;
  soundCues: WuggaSoundCue[];
  visualCues: WuggaVisualCue[];
  mixPlan: WuggaMixPlan;
  previewAvailable: false;
};

/** Builds a validated, editable cue manifest. This does not play, render or synthesise media. */
export function buildWuggaEffectTimeline(input: {
  sceneId: string;
  durationMs: number;
  soundCues: WuggaSoundCue[];
  visualCues: WuggaVisualCue[];
}): WuggaEffectTimeline {
  if (!input.sceneId || !Number.isFinite(input.durationMs) || input.durationMs <= 0) throw new Error('A scene and positive duration are required.');
  const soundCues = input.soundCues.filter(cue => cue.sceneId === input.sceneId);
  const visualCues = input.visualCues.filter(cue => cue.sceneId === input.sceneId);
  const mixPlan = buildWuggaMixPlan(soundCues, input.durationMs);
  return { schema: 'izakhono.wugga.effects-timeline.v1', sceneId: input.sceneId, durationMs: input.durationMs, soundCues, visualCues, mixPlan, previewAvailable: false };
}
