import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ledger = JSON.parse(readFileSync('products/topic-pdfs/products/TPDF-001-source-ledger.json', 'utf8'));
const metadata = JSON.parse(readFileSync('products/topic-pdfs/products/TPDF-001-household-budget.json', 'utf8'));
const validSourceStates = ['pending', 'verified', 'stale', 'inaccessible', 'contradicted', 'rejected'];
const validClaimStates = ['pending', 'verified', 'needs-qualification', 'unsupported', 'removed'];
assert.equal(ledger.schema, 'izakhono.topic-pdf-evidence-ledger/v1');
assert.equal(ledger.product_id, metadata.product_id);
assert.ok(Array.isArray(ledger.sources) && ledger.sources.length >= 2);
assert.ok(Array.isArray(ledger.claims) && ledger.claims.length >= 1);
assert.ok(['research-verification-pending', 'verified-for-editorial-review', 'blocked'].includes(ledger.status));

const sources = new Map();
for (const source of ledger.sources) {
  assert.match(source.source_id, /^S[0-9]{3,}$/);
  assert.ok(!sources.has(source.source_id), 'Duplicate source ID: ' + source.source_id);
  sources.set(source.source_id, source);
  for (const key of ['title', 'publisher', 'jurisdiction', 'source_type', 'accessed_on', 'reliability_notes', 'rights_notes']) assert.ok(source[key], 'Missing ' + key + ' for ' + source.source_id);
  assert.match(source.url, /^https:\/\//);
  assert.match(source.accessed_on, /^20\d{2}-\d{2}-\d{2}$/);
  assert.ok(validSourceStates.includes(source.verification_status));
  assert.ok(Array.isArray(source.claims_supported));
  assert.ok(Array.isArray(source.relevant_passages));
  if (source.verification_status === 'verified') {
    assert.ok(source.reviewer && source.reviewed_on && source.relevant_passages.length > 0,
      'Verified sources require a named human reviewer, date and passage locator.');
  }
}
const claims = new Map();
for (const claim of ledger.claims) {
  assert.match(claim.claim_id, /^CLAIM-[0-9]{3,}$/);
  assert.ok(!claims.has(claim.claim_id), 'Duplicate claim ID: ' + claim.claim_id);
  claims.set(claim.claim_id, claim);
  assert.ok(claim.draft_location && claim.claim_summary);
  assert.ok(validClaimStates.includes(claim.verification_status));
  assert.ok(Array.isArray(claim.source_ids) && claim.source_ids.length > 0);
  for (const sourceId of claim.source_ids) {
    assert.ok(sources.has(sourceId), 'Unknown source ID: ' + sourceId);
    assert.ok(sources.get(sourceId).claims_supported.includes(claim.claim_id),
      'Source/claim mapping is not reciprocal: ' + sourceId + ' / ' + claim.claim_id);
  }
}
for (const source of ledger.sources) {
  for (const claimId of source.claims_supported) {
    assert.ok(claims.has(claimId), 'Unknown claim ID: ' + claimId);
    assert.ok(claims.get(claimId).source_ids.includes(source.source_id),
      'Claim/source mapping is not reciprocal: ' + source.source_id + ' / ' + claimId);
  }
}
assert.equal(metadata.sources.length, ledger.sources.length);
const ledgerUrls = new Set(ledger.sources.map(s => s.url));
assert.equal(ledgerUrls.size, ledger.sources.length, 'Duplicate source URLs must be reconciled.');
for (const source of metadata.sources) assert.ok(ledgerUrls.has(source.url), 'Metadata source missing from ledger: ' + source.url);
if (ledger.status === 'verified-for-editorial-review') {
  assert.ok(ledger.claims.every(c => ['verified', 'needs-qualification', 'removed'].includes(c.verification_status)),
    'All claims must be resolved before editorial review.');
} else if (ledger.status === 'research-verification-pending') {
  assert.ok(ledger.claims.some(c => c.verification_status === 'pending' || c.verification_status === 'unsupported'),
    'Pending ledger must retain unresolved claims.');
}
console.log('TPDF-001 evidence source ledger checks passed.');
