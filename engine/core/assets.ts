import {access, readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {characterSchema, type CharacterConfig, type SceneConfig} from './schema.js';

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

export async function loadCharacter(
  characterId: string,
  episodeDir: string,
  actions: SceneConfig['characters'],
): Promise<CharacterConfig & {
  resolvedReferenceImage: string;
  resolvedAngles: Record<string, string>;
  resolvedExpressions: Record<string, string>;
  resolvedClothing: Record<string, string>;
}> {
  const configPath = await resolveAsset(`shared:characters/${characterId}/character.json`, episodeDir);
  const configAbsolute = path.resolve(projectRoot, configPath);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(configAbsolute, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read character "${characterId}" configuration: ${error instanceof Error ? error.message : String(error)}`);
  }

  const parsed = characterSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid character "${characterId}" configuration: ${parsed.error.message}`);
  }
  if (parsed.data.id !== characterId) {
    throw new Error(`Character folder "${characterId}" contains config for "${parsed.data.id}"`);
  }

  const [referenceImage, expressions, angles, clothing] = await Promise.all([
    resolveAsset(parsed.data.referenceImage, episodeDir),
    resolveRequestedAssets(parsed.data.expressions, actions.map((action) => action.expression ?? parsed.data.defaultExpression), episodeDir),
    resolveRequestedAssets(parsed.data.angles, actions.map((action) => action.angle ?? parsed.data.defaultAngle), episodeDir),
    resolveRequestedAssets(parsed.data.clothing, actions.flatMap((action) => action.clothing ? [action.clothing] : []), episodeDir),
  ]);
  return {
    ...parsed.data,
    resolvedReferenceImage: referenceImage,
    resolvedAngles: angles,
    resolvedExpressions: expressions,
    resolvedClothing: clothing,
  };
}

async function resolveRequestedAssets(
  record: Record<string, string>,
  requestedKeys: string[],
  episodeDir: string,
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const key of new Set(requestedKeys)) {
    const reference = record[key];
    if (reference) {
      result[key] = await resolveAsset(reference, episodeDir);
    }
  }
  return result;
}
