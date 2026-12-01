/**
 * IZAKHONO YOUTUBE STUDIO — episode planning contract.
 *
 * This module adds a YouTube-native editorial layer on top of Creator's
 * canonical production graph. It deliberately does not fabricate research,
 * scripts, voice consent, generation results or publication state.
 */

export type YouTubeAspect = '16:9' | '9:16' | '1:1';
export type EditorialStatus = 'draft' | 'needs_review' | 'approved';
export type ClaimStatus = 'unverified' | 'supported' | 'disputed' | 'rejected';

export interface YouTubeChannelProfile {
  id: string;
  name: string;
  ownerId: string;
  primaryLanguage: string;
  audience: string;
  niche: string;
  editorialPolicy: string[];
  defaultAspect: YouTubeAspect;
  defaultRuntimeSeconds: number;
}

export interface ResearchSource {
  id: string;
  url: string;
  title: string;
  publisher?: string;
  retrievedAt: string;
  notes?: string;
}

export interface ResearchClaim {
  id: string;
  text: string;
  sourceIds: string[];
  status: ClaimStatus;
  reviewerNotes?: string;
}

export interface ScriptSection {
  id: string;
  heading: string;
  narration: string;
  visualDirection?: string;
  claimIds: string[];
  estimatedStartSeconds: number;
  estimatedDurationSeconds: number;
}

export interface YouTubeEpisodeDraft {
  schema: 'izakhono.youtube/episode-v1';
  id: string;
  channelId: string;
  ownerId: string;
  title: string;
  topic: string;
  audience: string;
  language: string;
  aspect: YouTubeAspect;
  targetRuntimeSeconds: number;
  editorialStatus: EditorialStatus;
  scriptStatus: 'not_written' | 'draft' | 'reviewed';
  researchStatus: 'not_started' | 'in_progress' | 'reviewed';
  sources: ResearchSource[];
  claims: ResearchClaim[];
  sections: ScriptSection[];
  createdAt: string;
  updatedAt: string;
  publication: {
    status: 'not_connected' | 'package_ready' | 'approved' | 'uploaded' | 'scheduled' | 'published';
    youtubeVideoId?: string;
    publishedAt?: string;
  };
}

export interface EpisodeIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface EpisodeDraftInput {
  id: string;
  channel: YouTubeChannelProfile;
  topic: string;
  title?: string;
  targetRuntimeSeconds?: number;
  aspect?: YouTubeAspect;
  language?: string;
  createdAt?: string;
}

export function estimateNarrationSeconds(text: string, wordsPerMinute = 130): number {
  if (!Number.isFinite(wordsPerMinute) || wordsPerMinute < 60 || wordsPerMinute > 240) {
    throw new Error('Narration speed must be between 60 and 240 words per minute.');
  }
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return words === 0 ? 0 : Math.ceil(words / wordsPerMinute * 60);
}

/** Create a private editorial shell; no factual script or research is invented. */
export function createYouTubeEpisodeDraft(input: EpisodeDraftInput): YouTubeEpisodeDraft {
  const topic = input.topic.trim();
  if (!input.id.trim() || !input.channel.id.trim() || !input.channel.ownerId.trim()) {
    throw new Error('Episode, channel and owner identifiers are required.');
  }
  if (!topic) throw new Error('A YouTube topic is required.');
  const runtime = Math.round(input.targetRuntimeSeconds ?? input.channel.defaultRuntimeSeconds);
  if (!Number.isFinite(runtime) || runtime < 300 || runtime > 7200) {
    throw new Error('YouTube long-form target runtime must be between 5 and 120 minutes.');
  }
  const now = input.createdAt ?? new Date().toISOString();
  return {
    schema: 'izakhono.youtube/episode-v1',
    id: input.id,
    channelId: input.channel.id,
    ownerId: input.channel.ownerId,
    title: input.title?.trim() || topic,
    topic,
    audience: input.channel.audience,
    language: input.language?.trim() || input.channel.primaryLanguage,
    aspect: input.aspect ?? input.channel.defaultAspect,
    targetRuntimeSeconds: runtime,
    editorialStatus: 'draft',
    scriptStatus: 'not_written',
    researchStatus: 'not_started',
    sources: [],
    claims: [],
    sections: [],
    createdAt: now,
    updatedAt: now,
    publication: { status: 'not_connected' },
  };
}

/**
 * Re-time existing narration sections sequentially. This is a planning estimate,
 * not a rendered-video duration or a claim that narration audio exists.
 */
export function timeScriptSections(
  sections: Array<Omit<ScriptSection, 'estimatedStartSeconds' | 'estimatedDurationSeconds'>>,
  wordsPerMinute = 130,
): ScriptSection[] {
  let cursor = 0;
  return sections.map(section => {
    const duration = estimateNarrationSeconds(section.narration, wordsPerMinute);
    const timed = { ...section, estimatedStartSeconds: cursor, estimatedDurationSeconds: duration };
    cursor += duration;
    return timed;
  });
}

export function validateYouTubeEpisode(episode: YouTubeEpisodeDraft): EpisodeIssue[] {
  const issues: EpisodeIssue[] = [];
  const sourceIds = new Set(episode.sources.map(source => source.id));
  const claimIds = new Set(episode.claims.map(claim => claim.id));
  const sectionIds = new Set(episode.sections.map(section => section.id));

  if (episode.targetRuntimeSeconds < 300 || episode.targetRuntimeSeconds > 7200) {
    issues.push({ code: 'RUNTIME_OUT_OF_RANGE', severity: 'error', message: 'Target runtime must be between 5 and 120 minutes.' });
  }
  if (sourceIds.size !== episode.sources.length) {
    issues.push({ code: 'DUPLICATE_SOURCE_ID', severity: 'error', message: 'Research source IDs must be unique.' });
  }
  if (claimIds.size !== episode.claims.length) {
    issues.push({ code: 'DUPLICATE_CLAIM_ID', severity: 'error', message: 'Research claim IDs must be unique.' });
  }
  if (sectionIds.size !== episode.sections.length) {
    issues.push({ code: 'DUPLICATE_SECTION_ID', severity: 'error', message: 'Script section IDs must be unique.' });
  }

  for (const source of episode.sources) {
    try {
      const url = new URL(source.url);
      if (url.protocol !== 'https:') throw new Error('https required');
    } catch {
      issues.push({ code: 'INVALID_SOURCE_URL', severity: 'error', message: `Research source "${source.id}" must have a valid HTTPS URL.` });
    }
    if (!source.retrievedAt || Number.isNaN(Date.parse(source.retrievedAt))) {
      issues.push({ code: 'INVALID_SOURCE_DATE', severity: 'error', message: `Research source "${source.id}" needs a valid retrieval timestamp.` });
    }
  }

  for (const claim of episode.claims) {
    if (claim.sourceIds.some(id => !sourceIds.has(id))) {
      issues.push({ code: 'MISSING_CLAIM_SOURCE', severity: 'error', message: `Claim "${claim.id}" references a missing source.` });
    }
    if (claim.status === 'supported' && claim.sourceIds.length === 0) {
      issues.push({ code: 'UNSOURCED_SUPPORTED_CLAIM', severity: 'error', message: `Claim "${claim.id}" cannot be marked supported without sources.` });
    }
    if (claim.status === 'unverified') {
      issues.push({ code: 'UNVERIFIED_CLAIM', severity: 'warning', message: `Claim "${claim.id}" remains unverified and must not be presented as fact-checked.` });
    }
  }

  for (const section of episode.sections) {
    if (section.claimIds.some(id => !claimIds.has(id))) {
      issues.push({ code: 'MISSING_SECTION_CLAIM', severity: 'error', message: `Script section "${section.id}" references a missing research claim.` });
    }
    if (section.estimatedStartSeconds < 0 || section.estimatedDurationSeconds < 0) {
      issues.push({ code: 'INVALID_SECTION_TIMING', severity: 'error', message: `Script section "${section.id}" has invalid timing.` });
    }
  }

  if (episode.scriptStatus === 'reviewed' && episode.sections.length === 0) {
    issues.push({ code: 'EMPTY_REVIEWED_SCRIPT', severity: 'error', message: 'A reviewed script must contain at least one section.' });
  }
  if (episode.researchStatus === 'reviewed' && episode.claims.some(claim => claim.status === 'unverified')) {
    issues.push({ code: 'RESEARCH_REVIEW_INCOMPLETE', severity: 'error', message: 'Research cannot be marked reviewed while claims remain unverified.' });
  }
  if (episode.publication.status !== 'not_connected' && episode.editorialStatus !== 'approved') {
    issues.push({ code: 'PUBLICATION_REQUIRES_EDITORIAL_APPROVAL', severity: 'error', message: 'A YouTube distribution state requires explicit editorial approval.' });
  }
  if (episode.publication.status === 'published' && !episode.publication.youtubeVideoId) {
    issues.push({ code: 'PUBLISHED_WITHOUT_VIDEO_ID', severity: 'error', message: 'Published status requires a verified YouTube video ID.' });
  }
  return issues;
}

export function estimateScriptRuntimeSeconds(episode: YouTubeEpisodeDraft): number {
  return episode.sections.reduce((total, section) => total + section.estimatedDurationSeconds, 0);
}
