import assert from 'node:assert/strict';
import { generatedRepositoryFiles, validateRepositoryFiles, repositoryAutomationCapabilities } from './repository.ts';

const project = { id: 'project-1', slug: 'allsport-tours', name: 'ALLSPORT TOURS' };
const files = generatedRepositoryFiles(project);
const contract = JSON.parse(files['.izakhono.repository.json']);

assert.equal(contract.preview.provider, 'izakhono-internal');
assert.equal(contract.preview.external_deployment, false);
assert.equal(contract.preview.storage_ownership_verified, false);
assert.deepEqual(contract.preview.provider_secrets, []);
assert.ok(files['.github/workflows/izakhono-internal-preview.yml']);
assert.ok(!files['.github/workflows/izakhono-isolated-preview.yml']);
assert.ok(!Object.values(files).some(content => content.includes('CLOUDFLARE_')));
assert.ok(!Object.values(files).some(content => content.includes('VERCEL_')));
assert.ok(!Object.values(files).some(content => content.includes('wrangler deploy')));
assert.ok(files['.github/workflows/izakhono-internal-preview.yml'].includes('npm run validate'));

const checks = validateRepositoryFiles(project, files);
assert.ok(checks.every(check => check.passed), JSON.stringify(checks, null, 2));

const capabilities = repositoryAutomationCapabilities({});
assert.equal(capabilities.internal_preview, true);
assert.equal(capabilities.internal_preview_storage_ownership_verified, false);
assert.equal(capabilities.provider_preview_workflow, false);
assert.deepEqual(capabilities.provider_preview_credentials_required, []);

const tampered = { ...files, '.github/workflows/izakhono-internal-preview.yml': files['.github/workflows/izakhono-internal-preview.yml'] + '\n      - run: wrangler deploy\n' };
const tamperedChecks = validateRepositoryFiles(project, tampered);
assert.equal(tamperedChecks.find(check => check.name === 'internal_preview_validation_workflow')?.passed, false);

console.log('IZAKHONO owned-preview repository tests passed.');
