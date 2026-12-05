import type { CinematicProduction, ProductionAsset } from './cinematic-production-graph';
import { compileCinematicMaster, type AudioTrackKind, type CinematicMasterPlan } from './cinematic-master-pipeline';

export type GraphAudioTimelineItem = {
  trackId: string;
  assetId: string;
  kind: AudioTrackKind;
  startSeconds: number;
  durationSeconds: number;
  gainDb: number;
};

export type GraphMasterRenderProfile = {
  fps: number;
  width: number;
  height: number;
  audioTracks: GraphAudioTimelineItem[];
};

function hasCompletedProducerEvidence(project: CinematicProduction, asset: ProductionAsset): boolean {
  if (asset.status !== 'completed' || !asset.storageKey?.trim()
    || !asset.contentHash || !/^[a-f0-9]{64}$/i.test(asset.contentHash)
    || !asset.provenance.licence?.trim()) return false;
  if (!asset.createdByTaskId) return false;
  const task = project.tasks.find(item => item.id === asset.createdByTaskId);
  return Boolean(task && task.status === 'completed' && task.outputAssetIds.includes(asset.id) && task.evidence?.trim());
}

function hasRightsEvidence(asset: ProductionAsset): boolean {
  const verifiedReview = asset.rightsReviews?.some(review =>
    review.decision === 'verified'
    && review.assetContentHash.toLowerCase() === asset.contentHash?.toLowerCase()
    && review.evidenceReferences.length > 0
    && Boolean(review.basis.trim()),
  );
  return Boolean(verifiedReview || asset.provenance.consentRecordIds.some(id => id.trim()));
}

/**
 * Adapts the canonical production graph to the provider-neutral master plan.
 * Timeline offsets/gains are explicit editorial decisions; all media identity,
 * storage, completion, provenance and approval facts are resolved from graph assets.
 */
export function compileMasterPlanFromProductionGraph(
  project: CinematicProduction,
  profile: GraphMasterRenderProfile,
): CinematicMasterPlan {
  const generationApproval = project.approvals.find(item => item.gate === 'generation');
  const generationApproved = generationApproval?.status === 'approved'
    && Boolean(generationApproval.approverId?.trim())
    && Boolean(generationApproval.decidedAt && Number.isFinite(Date.parse(generationApproval.decidedAt)));

  const shots = project.shots.map(shot => {
    const candidates = project.assets.filter(item => item.role === 'shot_video' && item.shotId === shot.id && item.kind === 'video');
    const asset = candidates.length === 1 ? candidates[0] : undefined;
    const producerEvidence = asset ? hasCompletedProducerEvidence(project, asset) : false;
    return {
      sequence: shot.sequence,
      shotId: shot.id,
      assetId: asset?.id ?? 'missing_' + shot.id,
      durationSeconds: shot.durationSeconds,
      approved: Boolean(generationApproved && asset && producerEvidence),
      evidence: asset && producerEvidence ? asset.contentHash : undefined,
    };
  });

  const audioTracks = profile.audioTracks.map(timeline => {
    const asset = project.assets.find(item => item.id === timeline.assetId);
    const validAudioAsset = Boolean(asset && asset.kind === 'audio' && hasCompletedProducerEvidence(project, asset));
    const rightsCleared = Boolean(asset && hasRightsEvidence(asset));
    return {
      ...timeline,
      approved: Boolean(validAudioAsset && rightsCleared),
      evidence: validAudioAsset && asset ? asset.contentHash : undefined,
      rightsEvidence: rightsCleared && asset
        ? [asset.provenance.licence, ...(asset.provenance.consentRecordIds ?? [])].filter(Boolean).join('; ')
          || asset.rightsReviews?.filter(review => review.decision === 'verified').map(review => review.reviewId).join('; ')
        : undefined,
    };
  });

  return compileCinematicMaster({
    projectId: project.id,
    fps: profile.fps,
    width: profile.width,
    height: profile.height,
    shots,
    audioTracks,
  });
}
