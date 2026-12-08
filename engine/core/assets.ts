import {access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export async function resolveAsset(reference: string, episodeDir: string): Promise<string> {
  const isShared = reference.startsWith('shared:');
  const relative = isShared ? path.join('assets', reference.slice('shared:'.length)) : reference;
  if (path.isAbsolute(relative)) {
    throw new Error(`Asset reference must be relative: "${reference}"`);
  }

  const base = isShared ? projectRoot : episodeDir;
  const absolute = path.resolve(base, relative);
  const relativeToBase = path.relative(base, absolute);
  if (relativeToBase.startsWith('..') || path.isAbsolute(relativeToBase)) {
    throw new Error(`Asset reference escapes its ${isShared ? 'shared library' : 'episode'}: "${reference}"`);
  }

  try {
    await access(absolute);
  } catch {
    throw new Error(`Missing asset "${reference}" (expected ${absolute})`);
  }

  return path.relative(projectRoot, absolute).split(path.sep).join('/');
}
