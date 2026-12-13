import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createVirtualFilesystem } from './virtual-filesystem.mjs';

const root = await mkdtemp(path.join(os.tmpdir(), 'node01-vfs-'));
const workspace = path.join(root, 'workspace');
const outside = path.join(root, 'outside');
const fs = createVirtualFilesystem(workspace);
try {
  await fs.init();
  await mkdir(outside);
  await writeFile(path.join(outside, 'secret.txt'), 'outside-data');
  await symlink(outside, path.join(workspace, 'escape'), 'dir');

  await fs.write('/safe.txt', 'inside-data');
  assert.equal(await fs.read('/safe.txt'), 'inside-data');
  await assert.rejects(fs.read('/escape/secret.txt'), /path escapes workspace|symbolic links/);
  await assert.rejects(fs.write('/escape/created.txt', 'must-not-escape'), /path escapes workspace|symbolic links/);
  await assert.rejects(fs.list('/escape'), /symbolic links/);
  await assert.rejects(fs.read('/../../outside/secret.txt'), /path escapes workspace/);
  await assert.rejects(fs.write('/../../outside/pwned.txt', 'no'), /path escapes workspace/);
  assert.equal(await readFile(path.join(outside, 'secret.txt'), 'utf8'), 'outside-data');
  console.log('NODE01 virtual filesystem boundary tests passed.');
} finally {
  await rm(root, { recursive: true, force: true });
}
