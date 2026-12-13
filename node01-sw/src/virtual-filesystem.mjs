import { constants } from 'node:fs';
import { lstat, mkdir, readdir, readFile, realpath, stat, open } from 'node:fs/promises';
import path from 'node:path';

export function createVirtualFilesystem(root) {
  const base = path.resolve(root);
  function lexical(input = '/') {
    const relative = String(input).replace(/^\/+/, '');
    const target = path.resolve(base, relative);
    if (target !== base && !target.startsWith(`${base}${path.sep}`)) throw new Error('path escapes workspace');
    return target;
  }
  async function contained(target) {
    const resolved = await realpath(target);
    if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) throw new Error('path escapes workspace');
    return resolved;
  }
  async function existing(input) {
    const target = lexical(input);
    await contained(base);
    const info = await lstat(target);
    if (info.isSymbolicLink()) throw new Error('symbolic links are not allowed in workspaces');
    return contained(target);
  }
  async function ensureDirectory(target) {
    const relative = path.relative(base, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('path escapes workspace');
    await contained(base);
    let cursor = base;
    for (const part of relative ? relative.split(path.sep) : []) {
      cursor = path.join(cursor, part);
      try {
        const info = await lstat(cursor);
        if (info.isSymbolicLink()) throw new Error('symbolic links are not allowed in workspaces');
        if (!info.isDirectory()) throw new Error('workspace parent must be a real directory');
        await contained(cursor);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await mkdir(cursor);
        const created = await lstat(cursor);
        if (created.isSymbolicLink()) throw new Error('symbolic links are not allowed in workspaces');
        if (!created.isDirectory()) throw new Error('workspace parent must be a real directory');
        await contained(cursor);
      }
    }
  }
  return {
    async init() { await mkdir(base, { recursive: true }); await contained(base); },
    async list(input = '/') {
      const target = await existing(input);
      const names = await readdir(target, { withFileTypes: true });
      return names.map((entry) => ({ name: entry.name, type: entry.isDirectory() ? 'directory' : 'file' }));
    },
    async read(input) { return readFile(await existing(input), 'utf8'); },
    async write(input, content) {
      const target = lexical(input);
      await ensureDirectory(path.dirname(target));
      try {
        const info = await lstat(target);
        if (info.isSymbolicLink()) throw new Error('symbolic links are not allowed in workspaces');
        await contained(target);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW || 0);
      const handle = await open(target, flags, 0o600);
      try { await handle.writeFile(String(content), 'utf8'); } finally { await handle.close(); }
    },
    async info(input) {
      const result = await stat(await existing(input));
      return { size: result.size, directory: result.isDirectory(), modified_at: result.mtime.toISOString() };
    }
  };
}
