import { hasVerifiedSourceRights, type ProductionAsset } from './cinematic-production-graph';

export interface InspectedMediaMetadata {
  container: string;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  durationSeconds: number;
  frameRate?: number;
  sampleRate?: number;
  channels?: number;
}

export interface SourceMediaInspectionEvidence {
  schema: 'izakhono.creator/source-media-inspection-v1';
  assetId: string;
  assetContentHash: string;
  mimeType: string;
  byteSize: number;
  inspectorId: string;
  inspectorVersion: string;
  inspectedAt: string;
  metadata: InspectedMediaMetadata;
}

export interface SourceMediaInspector {
  id: string;
  version: string;
  inspect(input: { bytes: Uint8Array; mimeType: string; kind: 'image' | 'video' | 'audio' }): Promise<InspectedMediaMetadata>;
}

export interface PreparedSourceMedia {
  evidence: SourceMediaInspectionEvidence;
  metadata: InspectedMediaMetadata;
}

/**
 * Runs technical inspection only after the source is stored, integrity-checked,
 * rights-cleared and consent-cleared. The inspector is injected so FFprobe or
 * another native binary stays outside the Cloudflare request-worker bundle.
 */
export async function prepareSourceMedia(
  asset: ProductionAsset,
  bytes: Uint8Array,
  inspector: SourceMediaInspector,
  inspectedAt = new Date().toISOString(),
  maxBytes = 100 * 1024 * 1024,
): Promise<PreparedSourceMedia> {
  const source = asset.sourceEvidence;
  if (!['image', 'video', 'audio'].includes(asset.kind) || asset.role !== 'source' || asset.status !== 'completed' || !asset.storageKey || !asset.contentHash
    || !source || source.schema !== 'izakhono.creator/source-media-evidence-v1'
    || source.mimeType !== asset.mimeType
    || !hasVerifiedSourceRights(asset)) {
    throw new Error('Source preparation requires a completed, stored source asset with verified rights.');
  }
  if (source.consentStatus === 'unverified') {
    throw new Error('Source preparation is blocked until required consent is verified or formally marked not applicable.');
  }
  if (source.consentStatus === 'provided' && asset.provenance.consentRecordIds.length === 0) {
    throw new Error('Source preparation requires the referenced consent records.');
  }
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > maxBytes
    || bytes.byteLength !== source.byteSize) {
    throw new Error('Source bytes are empty, oversized or inconsistent with intake evidence.');
  }
  if (!/^[a-f0-9]{64}$/i.test(asset.contentHash) || source.sha256.toLowerCase() !== asset.contentHash.toLowerCase()) {
    throw new Error('Source intake and asset hashes do not agree.');
  }
  const digestBytes = new Uint8Array(bytes.byteLength);\n  digestBytes.set(bytes);\n  const digest = await crypto.subtle.digest('SHA-256', digestBytes.buffer);
  const actualHash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  if (actualHash !== asset.contentHash.toLowerCase()) throw new Error('Source bytes failed SHA-256 integrity verification.');
  if (!inspector || !inspector.id?.trim() || !inspector.version?.trim() || typeof inspector.inspect !== 'function') {
    throw new Error('A named, versioned media inspector is required.');
  }
  if (!Number.isFinite(Date.parse(inspectedAt))) throw new Error('Inspection timestamp is invalid.');
  const metadata = await inspector.inspect({ bytes, mimeType: source.mimeType, kind: asset.kind as 'image' | 'video' | 'audio' });
  if (!metadata || typeof metadata.container !== 'string' || !metadata.container.trim()
    || !Number.isFinite(metadata.durationSeconds) || metadata.durationSeconds < 0) {
    throw new Error('Media inspector returned invalid container or duration metadata.');
  }
  const positive = (value: number | undefined) => value === undefined || (Number.isFinite(value) && value > 0);
  if (![metadata.width, metadata.height, metadata.frameRate, metadata.sampleRate, metadata.channels].every(positive)) {
    throw new Error('Media inspector returned invalid technical dimensions or stream metadata.');
  }
  if (asset.kind === 'image' && (!metadata.width || !metadata.height)) {
    throw new Error('Image inspection must return pixel width and height.');
  }
  if (asset.kind === 'video' && (!metadata.width || !metadata.height || !metadata.videoCodec)) {
    throw new Error('Video inspection must return dimensions and video codec.');
  }
  if (asset.kind === 'audio' && (!metadata.audioCodec || !metadata.sampleRate || !metadata.channels)) {
    throw new Error('Audio inspection must return codec, sample rate and channel count.');
  }
  const evidence: SourceMediaInspectionEvidence = {
    schema: 'izakhono.creator/source-media-inspection-v1',
    assetId: asset.id,
    assetContentHash: actualHash,
    mimeType: source.mimeType,
    byteSize: bytes.byteLength,
    inspectorId: inspector.id,
    inspectorVersion: inspector.version,
    inspectedAt,
    metadata,
  };
  return { evidence, metadata };
}
