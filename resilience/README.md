# IZAKHONO Resilience Operations (IRO)

IRO is a software-first recovery capability. NODE01 is a logical software identity (`software-runtime`), not a physical host. Execution and storage are adapters; no laptop or named server is part of the identity contract.

## Implemented reference components

### Signed recovery manifests

`manifest.mjs` provides:
- deterministic canonical JSON for signing;
- Ed25519 manifest signing and verification;
- explicit logical NODE identity, release, source revision, capture time and retention metadata;
- per-object SHA-256 and byte-length descriptors;
- detection of missing objects, altered payloads, invalid signatures and duplicate object identifiers.

### Encrypted filesystem adapter

`encrypted-filesystem-adapter.mjs` provides a deterministic reference adapter for synthetic/non-production data:
- AES-256-GCM authenticated encryption;
- 32-byte key supplied in memory by the caller (production callers must retrieve it from an authorised secret manager);
- private directory/file creation modes where supported;
- atomic no-overwrite object publication using a temporary file and hard link;
- path traversal and symlink-directory checks;
- authenticated decryption and plaintext checksum verification.

This adapter is a reference implementation and local test substrate. It is not an independent off-site backup, managed key service, immutable vault, production restore service or proof of disaster-recovery readiness.

## Run tests

Requires Node.js 22 or later. No third-party package is required.

```sh
node resilience/manifest.test.mjs
node resilience/encrypted-filesystem-adapter.test.mjs
```

The GitHub Actions workflow `IZAKHONO IRO Manifest CI` runs both tests on changes under `resilience/`.

## API sketch

```js
import { generateKeyPairSync } from 'node:crypto';
import { createManifest, describeObject, verifyManifest } from './manifest.mjs';
import { createEncryptedFilesystemAdapter } from './encrypted-filesystem-adapter.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const payload = Buffer.from('synthetic fixture');
const object = describeObject({ objectId: 'fixtures/state.json', mediaType: 'application/json', bytes: payload });
const manifest = createManifest({
  assetId: 'example-service', sourceRevision: '0123456789abcdef0123456789abcdef01234567',
  release: 'example-1', objects: [object], retentionPolicy: 'test-only',
  signerId: 'test-signer', privateKey
});
const result = verifyManifest(manifest, { publicKey, objects: { [object.objectId]: payload } });
if (!result.valid) throw new Error(result.failures.join('; '));

// Keep this key in an approved secret manager in deployed environments.
const storage = createEncryptedFilesystemAdapter({ root: '/secure/iro-test-store', encryptionKey: Buffer.alloc(32) });
await storage.put(object.objectId, payload);
```

The example key is intentionally an in-memory placeholder for illustration only; never use a hard-coded key in production.

## Next implementation gates

1. Object-store interface and authorised owned/external adapters.
2. Key-management adapter and key rotation tests.
3. Signed append-only evidence ledger.
4. Isolated restore orchestration and cleanup.
5. Schema/application/agent-policy validation after restore.
6. Portfolio integration with BUILDER, FORTRESS, AGENT COMMAND and ONE.
7. Independent recovery drills with measured RPO/RTO.

Production promotion remains blocked until the relevant restore and security evidence exists. No production backups, external replication, paid resources or live recovery drills are claimed by this reference implementation.
