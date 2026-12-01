import {
  createYouTubeEpisodeDraft,
  estimateNarrationSeconds,
  estimateScriptRuntimeSeconds,
  timeScriptSections,
  validateYouTubeEpisode,
  type YouTubeChannelProfile,
} from './youtube-studio';

const channel: YouTubeChannelProfile = {
  id: 'channel-faith',
  name: 'Sample educational channel',
  ownerId: 'owner-1',
  primaryLanguage: 'en-ZA',
  audience: 'Adults seeking accessible educational content',
  niche: 'Education',
  editorialPolicy: ['Use traceable sources', 'Separate fact from opinion'],
  defaultAspect: '16:9',
  defaultRuntimeSeconds: 600,
};

const draft = createYouTubeEpisodeDraft({
  id: 'episode-1',
  channel,
  topic: 'A sample topic for a long-form explainer',
  createdAt: '2026-12-01T00:00:00.000Z',
});
if (draft.publication.status !== 'not_connected' || draft.publication.youtubeVideoId) {
  throw new Error('New episode must remain private and unpublished.');
}
if (draft.sections.length !== 0 || draft.claims.length !== 0) {
  throw new Error('Draft creation must not invent scripts or research.');
}
if (estimateNarrationSeconds('one two three four', 120) !== 2) {
  throw new Error('Narration duration estimate is incorrect.');
}

const timed = timeScriptSections([
  { id: 'intro', heading: 'Introduction', narration: 'one two three four', claimIds: [] },
  { id: 'body', heading: 'Main point', narration: 'one two three four five six', claimIds: [] },
], 120);
if (timed[0].estimatedStartSeconds !== 0 || timed[1].estimatedStartSeconds !== 2) {
  throw new Error('Script sections were not timed sequentially.');
}
const completedDraft = {
  ...draft,
  sections: timed,
  scriptStatus: 'reviewed' as const,
};
if (estimateScriptRuntimeSeconds(completedDraft) !== 5) {
  throw new Error('Episode runtime estimate is incorrect.');
}

const sourced = {
  ...completedDraft,
  sources: [{ id: 'src-1', url: 'https://example.org/source', title: 'Example source', retrievedAt: '2026-12-01T00:00:00.000Z' }],
  claims: [{ id: 'claim-1', text: 'A claim for test purposes', sourceIds: ['src-1'], status: 'supported' as const }],
  sections: [{ ...timed[0], claimIds: ['claim-1'] }, timed[1]],
  researchStatus: 'reviewed' as const,
};
if (validateYouTubeEpisode(sourced).some(issue => issue.severity === 'error')) {
  throw new Error('Valid sourced episode was rejected.');
}

const unsupported = {
  ...draft,
  claims: [{ id: 'claim-2', text: 'Unsupported test claim', sourceIds: [], status: 'supported' as const }],
};
if (!validateYouTubeEpisode(unsupported).some(issue => issue.code === 'UNSOURCED_SUPPORTED_CLAIM')) {
  throw new Error('An unsourced claim must not be marked supported.');
}
const unverified = {
  ...draft,
  claims: [{ id: 'claim-3', text: 'Unverified test claim', sourceIds: [], status: 'unverified' as const }],
};
if (!validateYouTubeEpisode(unverified).some(issue => issue.code === 'UNVERIFIED_CLAIM')) {
  throw new Error('Unverified factual claims must be flagged.');
}
const falsePublish = {
  ...draft,
  publication: { status: 'published' as const },
};
if (!validateYouTubeEpisode(falsePublish).some(issue => issue.code === 'PUBLICATION_REQUIRES_EDITORIAL_APPROVAL')) {
  throw new Error('Publication must require editorial approval.');
}

let invalidRuntimeRejected = false;
try {
  createYouTubeEpisodeDraft({ id: 'bad', channel, topic: 'Too short', targetRuntimeSeconds: 60 });
} catch {
  invalidRuntimeRejected = true;
}
if (!invalidRuntimeRejected) throw new Error('A sub-five-minute long-form target must be rejected.');

console.log('IZAKHONO YOUTUBE STUDIO episode foundation: PASS');
