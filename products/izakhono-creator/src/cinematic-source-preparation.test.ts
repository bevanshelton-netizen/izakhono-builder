import { prepareSourceMedia } from './cinematic-source-preparation';
import type { ProductionAsset } from './cinematic-production-graph';

const bytes = new Uint8Array([1, 2, 3, 4]);
const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map(value => value.toString(16).padStart(2, '0')).join('');
const asset: ProductionAsset = {
  id: 'source-1', kind: 'image', status: 'completed', source: 'user', role: 'source',
  storageKey: 'projects/project-1/source/source-1', contentHash: hash, mimeType: 'image/png',
  parentAssetIds: [], provenance: { createdAt: '2026-11-28T10:00:00.000Z', consentRecordIds: [] },
  sourceEvidence: {
    schema: 'izakhono.creator/source-media-evidence-v1', origin: 'user_upload',
    originalFilename: 'still.png', mimeType: 'image/png', byteSize: bytes.byteLength,
    sha256: hash, receivedAt: '2026-11-28T10:00:00.000Z', receivedBy: 'reviewer',
    licenceDeclaration: 'Owner supplied', rightsReviewStatus: 'verified', consentStatus: 'not_applicable',
  },
  rightsReviews: [{
    schema: 'izakhono.creator/source-rights-review-v1', reviewId: 'rights-1',
    assetContentHash: hash, decision: 'verified', basis: 'Owner-provided rights evidence',
    evidenceReferences: ['evidence-1'], recordedAt: '2026-11-28T10:01:00.000Z', recordedBy: 'reviewer',
  }],
};
const inspector = {
  id: 'test-inspector', version: '1.0',
  async inspect() { return { container: 'png', durationSeconds: 0, width: 1920, height: 1080 }; },
};
const result = await prepareSourceMedia(asset, bytes, inspector, '2026-11-28T10:02:00.000Z');
if (result.evidence.assetContentHash !== hash || result.metadata.width !== 1920) throw new Error('Hash-bound source inspection failed.');
let rejected = false;
try {
  await prepareSourceMedia({ ...asset, sourceEvidence: { ...asset.sourceEvidence!, consentStatus: 'unverified' } }, bytes, inspector);
} catch { rejected = true; }
if (!rejected) throw new Error('Unverified consent must block preparation.');
rejected = false;
try { await prepareSourceMedia(asset, new Uint8Array([9, 9, 9, 9]), inspector); } catch { rejected = true; }
if (!rejected) throw new Error('Tampered source bytes must be rejected.');
rejected = false;
try {
  await prepareSourceMedia(asset, bytes, { ...inspector, async inspect() { return { container: 'png', durationSeconds: 0 }; } });
} catch { rejected = true; }
if (!rejected) throw new Error('Incomplete image metadata must be rejected.');
console.log('IZAKHONO source media preparation: PASS');
