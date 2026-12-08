import {access, readdir, readFile, rm, mkdir, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {projectRoot} from '../../core/assets.js';
import {rigPartNames, type RigPartName} from '../CharacterRequest.js';
import {validateSvg, type SvgValidation} from './validateSvg.js';
import {z} from 'zod';

export type AppearanceMetadata = {
  cacheKey: string;
  requestFingerprint: string;
  generationFingerprint: string;
  characterId: string;
  role: string;
  outfit?: string;
  accessories: string[];
  provider: string;
  model: string;
  prompt: string;
  sourceCharacter: string;
  sourceIdentityHash: string;
  identityHash: string;
  sourceSvgHash: string;
  createdAt: string;
  rigMode: 'rigged' | 'flat';
  compatibilityWarnings: string[];
  generationSettings: Record<string, string | number | boolean>;
};
const appearanceMetadataSchema = z.object({
  cacheKey: z.string().regex(/^[a-f0-9]{64}$/),
  requestFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  generationFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  characterId: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  role: z.string().min(1),
  outfit: z.string().optional(),
  accessories: z.array(z.string()),
  provider: z.string().min(1),
  model: z.string().min(1),
  prompt: z.string(),
  sourceCharacter: z.string().min(1),
  sourceIdentityHash: z.string().regex(/^[a-f0-9]{64}$/),
  identityHash: z.string().regex(/^[a-f0-9]{64}$/),
  sourceSvgHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string().min(1),
  rigMode: z.enum(['rigged', 'flat']),
  compatibilityWarnings: z.array(z.string()),
  generationSettings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
});

export type CachedAppearance = {
  metadata: AppearanceMetadata;
  directory: string;
  svgPath: string;
  layerPaths: Partial<Record<RigPartName, string>>;
};

export function stableHash(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

export type AppearanceFingerprintInput = {
  characterId: string;
  identityHash: string;
  sourceSvgHash: string;
  role: string;
  outfit?: string;
  accessories: string[];
  prompt: string;
  providerId: string;
  model: string;
  generationSettings: Record<string, string | number | boolean>;
};

export function createAppearanceRequestFingerprint(input: Pick<
  AppearanceFingerprintInput,
  'characterId' | 'identityHash' | 'sourceSvgHash' | 'role' | 'outfit' | 'accessories' | 'prompt'
>): string {
  return stableHash({
    characterId: input.characterId,
    identityHash: input.identityHash,
    sourceSvgHash: input.sourceSvgHash,
    role: input.role,
    outfit: input.outfit,
    accessories: [...new Set(input.accessories)].sort(),
    prompt: input.prompt,
  });
}

export function createAppearanceFingerprints(input: AppearanceFingerprintInput): {
  requestFingerprint: string;
  generationFingerprint: string;
  sourceIdentityHash: string;
} {
  const requestFingerprint = createAppearanceRequestFingerprint(input);
  return {
    requestFingerprint,
    generationFingerprint: stableHash({
      requestFingerprint,
      providerId: input.providerId,
      model: input.model,
      generationSettings: input.generationSettings,
    }),
    sourceIdentityHash: stableHash({identityHash: input.identityHash, sourceSvgHash: input.sourceSvgHash}),
  };
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export class AppearanceCache {
  private readonly root: string;

  constructor(assetRoot = path.join(projectRoot, 'assets', 'characters')) {
    this.root = path.resolve(assetRoot);
  }

  async findLatest(characterId: string, generationFingerprint: string): Promise<CachedAppearance | undefined> {
    return this.findMatching(characterId, (metadata) => metadata.generationFingerprint === generationFingerprint);
  }

  async findLatestForAppearance(characterId: string, requestFingerprint: string): Promise<CachedAppearance | undefined> {
    return this.findMatching(characterId, (metadata) => metadata.requestFingerprint === requestFingerprint);
  }

  private async findMatching(
    characterId: string,
    matchesFingerprint: (metadata: AppearanceMetadata) => boolean,
  ): Promise<CachedAppearance | undefined> {
    const directory = this.characterAppearanceRoot(characterId);
    let entries;
    try {
      entries = await readdir(directory, {withFileTypes: true});
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return undefined;
      throw new Error(`Cannot inspect appearance cache for "${characterId}": ${error instanceof Error ? error.message : String(error)}`);
    }

    const matches: CachedAppearance[] = [];
    for (const entry of entries.filter((item) => item.isDirectory())) {
      const metadataPath = path.join(directory, entry.name, 'metadata.json');
      try {
        const parsed = appearanceMetadataSchema.safeParse(JSON.parse(await readFile(metadataPath, 'utf8')) as unknown);
        if (!parsed.success) throw new Error(parsed.error.message);
        const metadata = parsed.data;
        if (!matchesFingerprint(metadata)) continue;
        matches.push(await this.readCachedAppearance(directory, entry.name, metadata));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw new Error(`Cached appearance "${entry.name}" for "${characterId}" is invalid: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return matches.sort((a, b) => b.metadata.createdAt.localeCompare(a.metadata.createdAt))[0];
  }

  async list(characterId?: string): Promise<AppearanceMetadata[]> {
    const characterIds = characterId ? [characterId] : await this.listCharacterIds();
    const records: AppearanceMetadata[] = [];
    for (const id of characterIds) {
      const directory = this.characterAppearanceRoot(id);
      let entries;
      try {
        entries = await readdir(directory, {withFileTypes: true});
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw new Error(`Cannot list appearance cache for "${id}": ${error instanceof Error ? error.message : String(error)}`);
      }
      for (const entry of entries.filter((item) => item.isDirectory())) {
        try {
          const parsed = appearanceMetadataSchema.safeParse(JSON.parse(await readFile(path.join(directory, entry.name, 'metadata.json'), 'utf8')) as unknown);
          if (!parsed.success) throw new Error(parsed.error.message);
          const value = parsed.data;
          if (value.characterId === id && value.cacheKey === entry.name) records.push(value);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
          throw new Error(`Invalid cache metadata at ${path.join(directory, entry.name)}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async write(
    metadata: Omit<AppearanceMetadata, 'cacheKey' | 'createdAt' | 'rigMode' | 'compatibilityWarnings'> & {
      cacheKey?: string;
      createdAt?: string;
      forceNonce?: string;
    },
    svg: string,
    layers: Partial<Record<RigPartName, string>> = {},
  ): Promise<CachedAppearance> {
    this.verifyAppearanceMetadata(metadata);
    const baseValidation = validateSvg(svg, 'Generated character appearance');
    if (!this.isStandardViewBox(baseValidation.viewBox)) {
      throw new Error('Generated character SVG must use the standardized viewBox "0 0 360 520".');
    }
    const validLayers: Partial<Record<RigPartName, string>> = {};
    const layerWarnings: string[] = [];
    for (const [part, source] of Object.entries(layers)) {
      if (!rigPartNames.includes(part as RigPartName)) throw new Error(`Generated character asset uses unknown rig part "${part}"`);
      if (!source) continue;
      try {
        const layerValidation = validateSvg(source, `Generated character ${part} layer`);
        if (!this.sameViewBox(baseValidation.viewBox, layerValidation.viewBox)) {
          layerWarnings.push(`Generated ${part} layer has a viewBox incompatible with the complete SVG and was ignored.`);
        } else {
          validLayers[part as RigPartName] = source;
        }
      } catch (error) {
        layerWarnings.push(`Generated ${part} layer is invalid and was ignored: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const rigMode = this.isStandardViewBox(baseValidation.viewBox)
      && rigPartNames.every((part) => Boolean(validLayers[part]))
      ? 'rigged'
      : 'flat';
    const missingParts = rigPartNames.filter((part) => !validLayers[part]);
    const compatibilityWarnings = [
      ...layerWarnings,
      ...(rigMode === 'flat'
        ? [`Generated appearance will render as a flat SVG; missing compatible rig parts: ${missingParts.length ? missingParts.join(', ') : '(none; the SVG viewBox is non-standard)'}.`]
        : []),
    ];
    const {cacheKey: requestedCacheKey, createdAt, forceNonce, ...metadataFields} = metadata;
    const cacheKey = requestedCacheKey ?? stableHash({
      generationFingerprint: metadataFields.generationFingerprint,
      nonce: forceNonce,
    });
    if (!/^[a-f0-9]{64}$/.test(cacheKey)) throw new Error(`Invalid appearance cache key "${cacheKey}"`);
    const characterRoot = this.characterAppearanceRoot(metadata.characterId);
    const directory = path.join(characterRoot, cacheKey);
    const completeMetadata: AppearanceMetadata = {
      ...metadataFields,
      cacheKey,
      createdAt: createdAt ?? new Date().toISOString(),
      rigMode,
      compatibilityWarnings,
    };
    await mkdir(characterRoot, {recursive: true});
    const temporaryDirectory = path.join(characterRoot, `.tmp-${cacheKey}-${randomUUID()}`);
    await mkdir(temporaryDirectory);
    try {
      await writeFile(path.join(temporaryDirectory, 'appearance.svg'), svg, {encoding: 'utf8', flag: 'wx'});
      const layerPaths: Partial<Record<RigPartName, string>> = {};
      for (const part of rigPartNames) {
        if (!validLayers[part]) continue;
        const layerPath = path.join(temporaryDirectory, `${part}.svg`);
        await writeFile(layerPath, validLayers[part]!, {encoding: 'utf8', flag: 'wx'});
        layerPaths[part] = path.join(directory, `${part}.svg`);
      }
      await writeFile(path.join(temporaryDirectory, 'metadata.json'), `${JSON.stringify(completeMetadata, null, 2)}\n`, {encoding: 'utf8', flag: 'wx'});
      let exists = true;
      try {
        await access(directory);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') exists = false;
        else throw error;
      }
      if (exists) {
        await rm(temporaryDirectory, {recursive: true});
        return await this.readCachedAppearance(characterRoot, cacheKey, completeMetadata);
      }
      await rename(temporaryDirectory, directory);
      return {
        metadata: completeMetadata,
        directory,
        svgPath: path.join(directory, 'appearance.svg'),
        layerPaths,
      };
    } catch (error) {
      await rm(temporaryDirectory, {recursive: true, force: true});
      throw error;
    }
  }

  async invalidate(characterId: string, cacheKey: string): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(cacheKey)) throw new Error(`Invalid appearance cache key "${cacheKey}"`);
    const directory = path.join(this.characterAppearanceRoot(characterId), cacheKey);
    const relative = path.relative(this.characterAppearanceRoot(characterId), directory);
    if (relative !== cacheKey || path.isAbsolute(relative)) throw new Error('Appearance cache path is invalid');
    try {
      await rm(directory, {recursive: true});
    } catch (error) {
      throw new Error(`Cannot invalidate appearance "${cacheKey}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async readCachedAppearance(root: string, key: string, metadata: AppearanceMetadata): Promise<CachedAppearance> {
    if (!/^[a-f0-9]{64}$/.test(key) || metadata.cacheKey !== key) throw new Error('Cache key does not match metadata');
    this.verifyAppearanceMetadata(metadata);
    const directory = path.join(root, key);
    const svgPath = path.join(directory, 'appearance.svg');
    const baseValidation = validateSvg(await readFile(svgPath, 'utf8'), svgPath);
    if (!this.isStandardViewBox(baseValidation.viewBox)) {
      throw new Error('Cached appearance SVG does not use the standardized 0 0 360 520 viewBox');
    }
    const layerPaths: Partial<Record<RigPartName, string>> = {};
    for (const part of rigPartNames) {
      const layerPath = path.join(directory, `${part}.svg`);
      try {
        const layerValidation = validateSvg(await readFile(layerPath, 'utf8'), layerPath);
        if (this.sameViewBox(baseValidation.viewBox, layerValidation.viewBox)) layerPaths[part] = layerPath;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
    }
    if (metadata.rigMode === 'rigged' && (
      !this.isStandardViewBox(baseValidation.viewBox)
      || !rigPartNames.every((part) => Boolean(layerPaths[part]))
    )) {
      throw new Error('Cached rig metadata does not match the validated SVG layers');
    }
    return {metadata, directory, svgPath, layerPaths};
  }

  private verifyAppearanceMetadata(metadata: Omit<AppearanceMetadata, 'cacheKey' | 'createdAt' | 'rigMode' | 'compatibilityWarnings'>): void {
    if (metadata.sourceCharacter !== metadata.characterId) {
      throw new Error(`Appearance source character "${metadata.sourceCharacter}" does not match character "${metadata.characterId}"`);
    }
    const expected = createAppearanceFingerprints({
      characterId: metadata.characterId,
      identityHash: metadata.identityHash,
      sourceSvgHash: metadata.sourceSvgHash,
      role: metadata.role,
      outfit: metadata.outfit,
      accessories: metadata.accessories,
      prompt: metadata.prompt,
      providerId: metadata.provider,
      model: metadata.model,
      generationSettings: metadata.generationSettings,
    });
    if (metadata.sourceIdentityHash !== expected.sourceIdentityHash
      || metadata.requestFingerprint !== expected.requestFingerprint
      || metadata.generationFingerprint !== expected.generationFingerprint) {
      throw new Error('Appearance fingerprint or character identity metadata does not match its stored generation settings');
    }
  }

  private sameViewBox(left: SvgValidation['viewBox'], right: SvgValidation['viewBox']): boolean {
    return left.every((value, index) => value === right[index]);
  }

  private isStandardViewBox(value: SvgValidation['viewBox']): boolean {
    return this.sameViewBox(value, [0, 0, 360, 520]);
  }

  private characterAppearanceRoot(characterId: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(characterId)) throw new Error(`Invalid character ID "${characterId}"`);
    const directory = path.resolve(this.root, characterId, 'generated', 'appearances');
    const relative = path.relative(this.root, directory);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Appearance cache path escapes the character asset root');
    return directory;
  }

  private async listCharacterIds(): Promise<string[]> {
    try {
      const entries = await readdir(this.root, {withFileTypes: true});
      return entries.filter((entry) => entry.isDirectory() && /^[a-zA-Z0-9_-]+$/.test(entry.name)).map((entry) => entry.name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new Error(`Cannot list character assets at ${this.root}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
