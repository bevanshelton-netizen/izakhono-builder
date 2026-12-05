import { buildCinematicMasterFfmpegArgs, buildCinematicVideoConcatManifest } from './cinematic-master-pipeline';
import { compileMasterPlanFromProductionGraph, type GraphMasterRenderProfile } from './cinematic-master-graph-adapter';
import { FACEBOOK_REELS_1080X1920, validateMediaProbe, validateMp4FastStart, type ProbeDocument } from './media-export-profile';
import { getRunnableTasks, updateTaskWithEvidence, type CinematicProduction, type ProductionAsset } from './cinematic-production-graph';

export type MasterRenderRuntime = {
  prepareWorkspace(paths: string[]): Promise<void>;
  cleanupWorkspace?(workspaceRoot: string): Promise<void>;
  run(command: string, args: string[]): Promise<{ stdout: string; stderr: string }>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  sha256(bytes: Uint8Array): Promise<string>;
};
export type MasterAssetStore = {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, bytes: Uint8Array, metadata: { contentType: string; sha256: string }): Promise<void>;
};
export type ProductionMasterRenderRequest = {
  renderTaskId: string;
  masterAssetId: string;
  recordedBy: string;
};
export type ProductionMasterRenderResult = {
  production: CinematicProduction;
  asset: ProductionAsset;
  plan: ReturnType<typeof compileMasterPlanFromProductionGraph>;
  contentHash: string;
  byteLength: number;
  machineChecks: Array<{ id: string; passed: boolean; actual: string; expected: string }>;
};

const safeId = (value: string) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);
const sha256 = (value: string | undefined): value is string => Boolean(value && /^[a-f0-9]{64}$/i.test(value));

/**
 * Materialises only graph-approved, hash-verified inputs into an isolated media
 * workspace, renders the canonical master plan, probes the actual MP4 and stores
 * only a verified output. Master approval remains a separate human gate.
 */
export async function executeProductionMasterRender(
  project: CinematicProduction,
  request: ProductionMasterRenderRequest,
  profile: GraphMasterRenderProfile,
  runtime: MasterRenderRuntime,
  store: MasterAssetStore,
  now: () => string = () => new Date().toISOString(),
): Promise<ProductionMasterRenderResult> {
  if (!safeId(request.renderTaskId) || !safeId(request.masterAssetId) || !request.recordedBy.trim()) {
    throw new Error('Render task, master asset and worker identity are required.');
  }
  if (project.assets.some(asset => asset.id === request.masterAssetId)) throw new Error('Master asset ID already exists.');
  const task = project.tasks.find(item => item.id === request.renderTaskId);
  if (!task || task.kind !== 'render' || !getRunnableTasks(project).some(item => item.id === task.id)) {
    throw new Error('A runnable canonical render task with completed dependencies is required.');
  }
  const plan = compileMasterPlanFromProductionGraph(project, profile);
  if (plan.status !== 'ready') {
    const blockers = plan.checks.filter(check => !check.passed).map(check => check.id).join(', ');
    throw new Error('Master render is blocked by production evidence: ' + blockers);
  }
  const requiredInputAssetIds = [...plan.shots.map(item => item.assetId), ...plan.audioTracks.map(item => item.assetId)];
  if (requiredInputAssetIds.some(assetId => !task.inputAssetIds.includes(assetId))) {
    throw new Error('Render task must declare every approved shot and audio asset as an explicit input.');
  }
  const workspaceRoot = '/work/' + (project.id + '_' + request.masterAssetId).replace(/[^a-zA-Z0-9_-]/g, '_');
  if (workspaceRoot.includes('..')) throw new Error('Unsafe master workspace identity.');
  const shotAssets = plan.shots.map(shot => {
    const asset = project.assets.find(item => item.id === shot.assetId);
    if (!asset?.storageKey || !sha256(asset.contentHash)) throw new Error('Approved shot asset is missing its canonical storage key or SHA-256: ' + shot.shotId);
    return { asset, path: workspaceRoot + '/video/' + asset.id + '.mp4' };
  });
  const audioAssets = plan.audioTracks.map(track => {
    const asset = project.assets.find(item => item.id === track.assetId);
    if (!asset?.storageKey || !sha256(asset.contentHash)) throw new Error('Approved audio asset is missing its canonical storage key or SHA-256: ' + track.trackId);
    return { asset, path: workspaceRoot + '/audio/' + asset.id };
  });
  const outputPath = workspaceRoot + '/output/master.mp4';
  const manifestPath = workspaceRoot + '/video.concat.txt';
  await runtime.prepareWorkspace([
    workspaceRoot,
    workspaceRoot + '/video', workspaceRoot + '/audio', workspaceRoot + '/output',
  ]);
  try {
  for (const item of [...shotAssets, ...audioAssets]) {
    const bytes = await store.get(item.asset.storageKey!);
    if (!bytes || bytes.byteLength === 0) throw new Error('Stored media object is missing or empty: ' + item.asset.id);
    const actualHash = await runtime.sha256(bytes);
    if (actualHash.toLowerCase() !== item.asset.contentHash!.toLowerCase()) {
      throw new Error('Stored media SHA-256 does not match the canonical asset record: ' + item.asset.id);
    }
    await runtime.writeFile(item.path, bytes);
  }
  const manifest = new TextEncoder().encode(buildCinematicVideoConcatManifest(plan, workspaceRoot));
  await runtime.writeFile(manifestPath, manifest);
  await runtime.run('ffmpeg', buildCinematicMasterFfmpegArgs(plan, workspaceRoot));
  const probeResult = await runtime.run('ffprobe', [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', outputPath,
  ]);
  let probe: ProbeDocument;
  try { probe = JSON.parse(probeResult.stdout) as ProbeDocument; }
  catch { throw new Error('Master ffprobe returned invalid JSON; output cannot be verified.'); }
  const output = await runtime.readFile(outputPath);
  if (!output.byteLength) throw new Error('Master render produced an empty MP4.');
  const contentHash = await runtime.sha256(output);
  if (!sha256(contentHash)) throw new Error('Master runtime did not return a valid SHA-256 digest.');
  const profileQa = validateMediaProbe(probe, {
    ...FACEBOOK_REELS_1080X1920,
    id: 'creator-cinematic-master-v1',
    video: { ...FACEBOOK_REELS_1080X1920.video, width: plan.width, height: plan.height, frameRate: { numerator: plan.fps, denominator: 1 } },
  });
  const fastStart = validateMp4FastStart(output);
  const actualDuration = Number(probe.format?.duration);
  const durationCheck = {
    id: 'master-duration-match',
    passed: Number.isFinite(actualDuration) && Math.abs(actualDuration - plan.durationSeconds) <= 0.1,
    actual: Number.isFinite(actualDuration) ? String(actualDuration) : 'unreadable',
    expected: 'within 0.1 seconds of ' + plan.durationSeconds,
  };
  const machineChecks = [...profileQa.checks, fastStart, durationCheck];
  if (!machineChecks.every(check => check.passed)) {
    throw new Error('Master MP4 failed machine QA: ' + machineChecks.filter(check => !check.passed).map(check => check.id).join(', '));
  }
  const objectKey = 'projects/' + encodeURIComponent(project.id) + '/masters/' + encodeURIComponent(request.masterAssetId) + '.mp4';
  const licence = [...new Set([...shotAssets, ...audioAssets].map(item => item.asset.provenance.licence).filter((value): value is string => Boolean(value?.trim())))].join('; ');
  const consentRecordIds = [...new Set([...shotAssets, ...audioAssets].flatMap(item => item.asset.provenance.consentRecordIds))];
  if (!licence) throw new Error('Master cannot be stored without inherited source licence evidence.');
  await runtime.cleanupWorkspace?.(workspaceRoot);
  await store.put(objectKey, output, { contentType: 'video/mp4', sha256: contentHash.toLowerCase() });
  const timestamp = now();
  const asset: ProductionAsset = {
    id: request.masterAssetId, kind: 'video', status: 'completed', source: 'assembled',
    role: 'master', storageKey: objectKey, contentHash: contentHash.toLowerCase(),
    mimeType: 'video/mp4', width: plan.width, height: plan.height,
    durationSeconds: plan.durationSeconds,
    parentAssetIds: [...new Set([...plan.shots.map(item => item.assetId), ...plan.audioTracks.map(item => item.assetId)])],
    provenance: { createdAt: timestamp, licence, consentRecordIds },
  };
  let updated: CinematicProduction = { ...project, assets: [...project.assets, asset] };
  updated = updateTaskWithEvidence(updated, task.id, {
    status: 'completed',
    evidence: JSON.stringify({
      masterAssetId: asset.id, sha256: contentHash.toLowerCase(), byteLength: output.byteLength,
      profileId: 'creator-cinematic-master-v1', recordedBy: request.recordedBy,
      recordedAt: timestamp, checks: machineChecks,
    }),
  });
  updated = {
    ...updated,
    tasks: updated.tasks.map(item => item.id === task.id
      ? { ...item, outputAssetIds: [...new Set([...item.outputAssetIds, asset.id])] }
      : item),
    // A newly rendered master invalidates any prior master/distribution sign-off.
    approvals: updated.approvals.map(approval => approval.gate === 'master' || approval.gate === 'distribution'
      ? { ...approval, status: 'pending', approverId: undefined, decidedAt: undefined, notes: undefined }
      : approval),
  };
  return { production: updated, asset, plan, contentHash: contentHash.toLowerCase(), byteLength: output.byteLength, machineChecks };
  } catch (error) {
    if (runtime.cleanupWorkspace) {
      try { await runtime.cleanupWorkspace(workspaceRoot); } catch { /* preserve the original render failure */ }
    }
    throw error;
  }
}
