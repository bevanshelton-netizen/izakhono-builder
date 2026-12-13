import { mkdir, readdir, readFile, stat, writeFile, lstat, open } from 'node:fs/promises';
import path from 'node:path';

export function createVirtualFilesystem(root) {
  const base = path.resolve(root);
  const safe = (input = '/') => {
    const relative = String(input).replace(/^\\/+/, '');
    const target = path.resolve(base, relative);
    if (target !== base && !target.startsWith(`${base}${path.sep}`)) throw new Error('path escapes workspace');
    return target;
  };

  async function assertNoSymlinks(target, allowMissing = false) {
    const relative = path.relative(base, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('path escapes workspace');
    let cursor = base;
    const parts = relative ? relative.split(path.sep) : [];
    for (let i = 0; i <= parts.length; i++) {
      if (i > 0) cursor = path.join(cursor, parts[i - 1]);
      try {
        const entry = await lstat(cursor);
        if (entry.isSymbolicLink()) throw new Error('symbolic links are not allowed in workspaces');
        if (i < parts.length && !entry.isDirectory()) throw new Error('workspace path component is not a directory');
      } catch (error) {
        if (error.code === 'ENOENT' && allowMissing) return;
        throw error;
      }
    }
  }

  return {
    async init() {
      await mkdir(base, { recursive: true });
      await assertNoSymlinks(base);
    },
    async list(input = '/') {
      const target = safe(input);
      await assertNoSymlinks(target);
      const names = await readdir(target, { withFileTypes: true });
      return names.map((entry) => ({ name: entry.name, type: entry.isDirectory() ? 'directory' : 'file' }));
    },
    async read(input) {
      const target = safe(input);
      await assertNoSymlinks(target);
      const handle = await open(target, 'r');
      try { return await handle.readFile('utf8'); } finally { await handle.close(); }
    },
    async write(input, content) {
      const target = safe(input);
      const parent = path.dirname(target);
      await assertNoSymlinks(parent, true);
      await mkdir(parent, { recursive: true });
      await assertNoSymlinks(parent);
      await assertNoSymlinks(target, true);
      const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW || 0);
      const handle = await open(target, flags, 0o600);
      try { await handle.writeFile(String(content), 'utf8'); } finally { await handle.close(); }
    },
    async info(input) {
      const target = safe(input);
      await assertNoSymlinks(target);
      const result = await stat(target);
      return { size: result.size, directory: result.isDirectory(), modified_at: result.mtime.toISOString() };
    }
  };
}
