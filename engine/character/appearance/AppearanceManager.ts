import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {projectRoot} from '../../core/assets.js';
import type {CharacterPreparationOptions, PreparedAppearance} from '../CharacterContext.js';
import type {AppearanceRequest, CharacterRequest, RigPartName} from '../CharacterRequest.js';
import type {CharacterDefinition} from '../CharacterRegistry.js';
import {
  AppearanceCache,
  createAppearanceFingerprints,
  createAppearanceRequestFingerprint,
  stableHash,
  type CachedAppearance,
} from './AppearanceCache.js';
import type {AppearanceGenerationRequest, CharacterAssetProvider} from './ai/CharacterAssetProvider.js';
import {CharacterAssetGenerator} from './ai/CharacterAssetGenerator.js';
import {validateSvg} from './validateSvg.js';

export type ResolvedAppearance = PreparedAppearance & {
  rigParts: Partial<Record<RigPartName, string>>;
  rigMode: 'rigged' | 'flat';
  compatibilityWarnings: string[];
  cached?: CachedAppearance;
};

export class AppearanceManager {
  private readonly inFlight = new Map<string, Promise<CachedAppearance>>();

  constructor(
    private readonly cache = new AppearanceCache(),
    private readonly generator = new CharacterAssetGenerator(),
  ) {}

  async resolve(
    definition: CharacterDefinition,
    request: CharacterRequest,
    sourceImage: string,
    options: CharacterPreparationOptions = {},
  ): Promise<ResolvedAppearance> {
    const appearance = request.appearance;
    const role = appearance?.role;
    const variant = role ? definition.appearances[role] : undefined;
    const warnings: string[] = [];
    let baseImage = variant?.baseImage;
    let outfitReferences: string[] = [];
    let accessoryReferences: string[] = [];
    let cached: CachedAppearance | undefined;

    if (role && !variant) {
      const identity = await this.sourceIdentity(definition, sourceImage);
      const prompt = this.createPrompt(definition, request, role, appearance, options.prompt);
      const requestFingerprint = createAppearanceRequestFingerprint({
        characterId: definition.id,
        identityHash: identity.identityHash,
        sourceSvgHash: identity.sourceSvgHash,
        role,
        outfit: appearance?.outfit ?? request.clothing,
        accessories: [...new Set([...(appearance?.accessories ?? []), ...request.accessories])],
        prompt,
      });
      const policy = options.generationPolicy
        ?? (options.regenerate ? 'regenerate' : options.generateIfMissing ? 'generate-if-missing' : 'reuse');
      let provider = await this.generator.getConfiguredProvider(options.provider);
      if (policy !== 'reuse' && !provider) {
        provider = await this.generator.requireProvider(options.provider);
      }
      const fingerprints = provider
        ? createAppearanceFingerprints({
            characterId: definition.id,
            identityHash: identity.identityHash,
            sourceSvgHash: identity.sourceSvgHash,
            role,
            outfit: appearance?.outfit ?? request.clothing,
            accessories: [...new Set([...(appearance?.accessories ?? []), ...request.accessories])],
            prompt,
            providerId: provider.id,
            model: provider.model,
            generationSettings: provider.generationSettings ?? {},
          })
        : undefined;
      const generationFingerprint = fingerprints?.generationFingerprint;
      if (policy !== 'regenerate') {
        cached = generationFingerprint
          ? await this.cache.findLatest(definition.id, generationFingerprint)
          : await this.cache.findLatestForAppearance(definition.id, requestFingerprint);
      }
      if (!cached) {
        if (policy === 'reuse') {
          const anyProviderCache = generationFingerprint
            ? await this.cache.findLatestForAppearance(definition.id, requestFingerprint)
            : undefined;
          if (anyProviderCache) {
            throw new Error(`Character "${definition.id}" has a cached "${role}" appearance, but it does not match the configured provider, model, or generation settings. Run "npm run video:prepare -- <EpisodeName> --generate" with the current provider before rendering.`);
          }
          throw new Error(`Character "${definition.id}" has no configured or cached "${role}" appearance. Run "npm run video:prepare -- <EpisodeName> --generate" or add a manual appearance preset.`);
        }
        const existingGeneration = policy === 'regenerate' ? undefined : this.inFlight.get(generationFingerprint!);
        if (existingGeneration) {
          cached = await existingGeneration;
        } else {
          const generation = this.generateAndCache(
            definition,
            request,
            role,
            appearance,
            identity,
            requestFingerprint,
            generationFingerprint!,
            fingerprints!.sourceIdentityHash,
            provider!,
            prompt,
            policy,
          );
          if (policy === 'regenerate') {
            cached = await generation;
          } else {
            this.inFlight.set(generationFingerprint!, generation);
            try {
              cached = await generation;
            } finally {
              if (this.inFlight.get(generationFingerprint!) === generation) this.inFlight.delete(generationFingerprint!);
            }
          }
        }
      }
      baseImage = cached.svgPath;
      warnings.push(...cached.metadata.compatibilityWarnings);
      const hasCompleteRig = Object.keys(cached.layerPaths).length === 6;
      if (appearance?.rig === 'required' && !hasCompleteRig) {
        const missing = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']
          .filter((part) => !cached!.layerPaths[part as RigPartName]);
        throw new Error(`Character "${definition.id}" appearance "${role}" requires a compatible rig; cached assets are missing: ${missing.join(', ')}.`);
      }
      return {
        baseImage,
        outfitLayers: [],
        accessoryLayers: [],
        rigParts: hasCompleteRig ? cached.layerPaths : {},
        rigMode: hasCompleteRig ? 'rigged' : 'flat',
        compatibilityWarnings: warnings,
        cacheKey: cached.metadata.cacheKey,
        generated: true,
        cached,
      };
    }

    const requestedOutfit = appearance?.outfit ?? request.clothing;
    if (requestedOutfit) {
      const outfit = variant?.outfits[requestedOutfit] ?? definition.clothing[requestedOutfit];
      if (!outfit) {
        throw new Error(`Character "${definition.id}" has no outfit "${requestedOutfit}"${role ? ` for appearance "${role}"` : ''}`);
      }
      outfitReferences.push(outfit);
    } else if (role && variant) {
      const defaultOutfit = variant.outfits.default;
      if (defaultOutfit) outfitReferences.push(defaultOutfit);
    }

    const accessoryNames = [...new Set([...(appearance?.accessories ?? []), ...request.accessories])];
    for (const accessoryName of accessoryNames) {
      const accessory = variant?.accessories[accessoryName] ?? definition.accessories[accessoryName];
      if (!accessory) {
        throw new Error(`Character "${definition.id}" has no accessory "${accessoryName}"${role ? ` for appearance "${role}"` : ''}`);
      }
      accessoryReferences.push(accessory);
    }

    const rigMatchesAngle = !request.angle || request.angle === definition.defaultAngle;
    const configuredRig = rigMatchesAngle ? definition.rig?.parts ?? {} : {};
    if (!rigMatchesAngle && Object.keys(definition.rig?.parts ?? {}).length > 0) {
      warnings.push(`Character "${definition.id}" rig is mapped to angle "${definition.defaultAngle}"; using the flat "${request.angle}" angle instead.`);
    }
    const rigComplete = (['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const)
      .every((part) => Boolean(configuredRig[part]));
    if (Object.keys(configuredRig).length > 0 && !rigComplete) {
      warnings.push(`Character "${definition.id}" defines an incomplete rig; using the flat character image.`);
    }
    return {
      baseImage,
      outfitLayers: outfitReferences,
      accessoryLayers: accessoryReferences,
      rigParts: rigComplete ? configuredRig : {},
      rigMode: rigComplete && !baseImage ? 'rigged' : 'flat',
      compatibilityWarnings: warnings,
    };
  }

  async listGenerated(characterId?: string) {
    return this.cache.list(characterId);
  }

  async invalidate(characterId: string, cacheKey: string): Promise<void> {
    await this.cache.invalidate(characterId, cacheKey);
  }

  private async sourceIdentity(
    definition: CharacterDefinition,
    sourceImage: string,
  ): Promise<{source: string; identityHash: string; sourceSvgHash: string}> {
    const sourcePath = path.isAbsolute(sourceImage) ? sourceImage : path.resolve(projectRoot, sourceImage);
    let source: string;
    try {
      source = await readFile(sourcePath, 'utf8');
    } catch (error) {
      throw new Error(`Cannot read source character SVG "${sourceImage}": ${error instanceof Error ? error.message : String(error)}`);
    }
    validateSvg(source, `Source character "${definition.id}"`);
    const identityHash = stableHash({
      characterId: definition.id,
      characterName: definition.name,
      identityDescription: definition.identityDescription,
      styleDescription: definition.styleDescription,
    });
    const sourceSvgHash = stableHash(source);
    return {
      source,
      identityHash,
      sourceSvgHash,
    };
  }

  private async generateAndCache(
    definition: CharacterDefinition,
    request: CharacterRequest,
    role: string,
    appearance: AppearanceRequest | undefined,
    identity: {source: string; identityHash: string; sourceSvgHash: string},
    requestFingerprint: string,
    generationFingerprint: string,
    sourceIdentityHash: string,
    provider: CharacterAssetProvider,
    prompt: string,
    policy: 'generate-if-missing' | 'regenerate',
  ): Promise<CachedAppearance> {
    const requireRig = appearance?.rig === 'required';
    const generationRequest: AppearanceGenerationRequest = {
      characterId: definition.id,
      characterName: definition.name,
      identityDescription: definition.identityDescription,
      styleDescription: definition.styleDescription,
      role,
      outfit: appearance?.outfit ?? request.clothing,
      accessories: [...new Set([...(appearance?.accessories ?? []), ...request.accessories])],
      prompt,
      sourceSvg: identity.source,
      generationSettings: provider.generationSettings ?? {},
    };
    const generated = await this.generator.generate(generationRequest, provider);
    const cached = await this.cache.write({
      requestFingerprint,
      generationFingerprint,
      characterId: definition.id,
      role,
      outfit: generationRequest.outfit,
      accessories: generationRequest.accessories,
      provider: generated.provider.id,
      model: generated.provider.model,
      prompt,
      sourceCharacter: definition.id,
      sourceIdentityHash,
      identityHash: identity.identityHash,
      sourceSvgHash: identity.sourceSvgHash,
      generationSettings: generated.generationSettings,
      forceNonce: policy === 'regenerate' ? randomUUID() : undefined,
    }, generated.assets.svg, generated.assets.layers);
    if (requireRig && cached.metadata.rigMode !== 'rigged') {
      const missing = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']
        .filter((part) => !cached.layerPaths[part as RigPartName]);
      await this.cache.invalidate(definition.id, cached.metadata.cacheKey);
      throw new Error(`Character "${definition.id}" appearance "${role}" was not cached because a compatible rig was required; missing layers: ${missing.join(', ')}.`);
    }
    return cached;
  }

  private createPrompt(
    definition: CharacterDefinition,
    request: CharacterRequest,
    role: string,
    appearance: AppearanceRequest | undefined,
    explicitPrompt?: string,
  ): string {
    const userPrompt = appearance?.prompt ?? explicitPrompt;
    const outfit = appearance?.outfit ?? request.clothing;
    const accessories = [...new Set([...(appearance?.accessories ?? []), ...request.accessories])];
    const rigDirection = appearance?.rig === 'required'
      ? 'Return all six compatible, full-canvas rig layers; flat artwork is not acceptable.'
      : 'Return all six compatible, full-canvas rig layers when available; otherwise return the complete SVG without layers.';
    return [
      `Create a complete, original, full-body SVG appearance for character "${definition.name}" in the role "${role}".`,
      `Preserve identity, recognizable facial features, silhouette, proportions, and art style. Identity notes: ${definition.identityDescription || 'preserve the supplied reference exactly'}.`,
      `Style notes: ${definition.styleDescription || 'match the supplied reference SVG'}.`,
      `Outfit: ${outfit ?? 'role-appropriate clothing'}. Accessories: ${accessories.length ? accessories.join(', ') : 'none'}.`,
      'Use a transparent background and viewBox="0 0 360 520". Do not use raster images, scripts, external resources, or copyrighted characters.',
      'If outputting separate animated layers, provide every standardized layer: head, torso, leftArm, rightArm, leftLeg, rightLeg. Each layer must use the same full 360x520 viewBox and preserve registration.',
      rigDirection,
      userPrompt ? `Additional direction: ${userPrompt}` : '',
    ].filter(Boolean).join('\n');
  }
}
