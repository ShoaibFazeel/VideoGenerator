import path from 'node:path';
import {projectRoot} from '../core/assets.js';
import {validateSvgFile} from './appearance/validateSvg.js';
import type {CharacterPreparationContext, CharacterPreparationOptions, PreparedCharacter} from './CharacterContext.js';
import type {CharacterRequest} from './CharacterRequest.js';
import {CharacterRegistry} from './CharacterRegistry.js';
import {AppearanceManager} from './appearance/AppearanceManager.js';

export class CharacterFactory {
  constructor(
    private readonly registry = new CharacterRegistry(),
    private readonly appearances = new AppearanceManager(),
  ) {}

  async prepare(
    request: CharacterRequest,
    context: CharacterPreparationContext,
    options: CharacterPreparationOptions = {},
  ): Promise<PreparedCharacter> {
    const definition = await this.registry.load(request.character);
    const angle = request.angle ?? definition.defaultAngle;
    const angleReference = definition.angles[angle];
    if (!angleReference) {
      throw new Error(`Character "${request.character}" has no angle "${angle}"`);
    }
    const angleImage = await this.registry.resolveVisual(angleReference, context.episodeDir);
    const appearance = await this.appearances.resolve(definition, request, angleImage, options);
    const baseImage = appearance.baseImage
      ? await this.resolveAppearanceImage(appearance.baseImage, context.episodeDir)
      : angleImage;
    const expression = request.expression ?? definition.defaultExpression;
    const expressionReference = definition.expressions[expression];
    if (!expressionReference) {
      throw new Error(`Character "${request.character}" has no expression "${expression}"`);
    }
    const expressionImage = await this.registry.resolveVisual(expressionReference, context.episodeDir);
    const outfitLayers = await Promise.all(appearance.outfitLayers.map((reference) => this.registry.resolveVisual(reference, context.episodeDir)));
    const accessoryLayers = await Promise.all(appearance.accessoryLayers.map((reference) => this.registry.resolveVisual(reference, context.episodeDir)));
    const mouthShapes = Object.fromEntries(await Promise.all(
      Object.entries(definition.mouthShapes).map(async ([shape, reference]) => [
        shape,
        await this.registry.resolveVisual(reference, context.episodeDir),
      ] as const),
    ));
    let rigParts = Object.fromEntries(await Promise.all(
      Object.entries(appearance.rigParts).map(async ([part, reference]) => [
        part,
        await this.resolveAppearanceImage(reference, context.episodeDir),
      ] as const),
    )) as PreparedCharacter['rigParts'];
    let rigMode = appearance.rigMode;
    if (rigMode === 'rigged') {
      for (const [part, reference] of Object.entries(rigParts)) {
        if (path.extname(reference).toLowerCase() !== '.svg') {
          compatibilityWarning(appearance.compatibilityWarnings, `Character "${request.character}" rig part "${part}" is not SVG; using flat artwork.`);
          rigMode = 'flat';
          break;
        }
        const validation = await validateSvgFile(path.resolve(projectRoot, reference));
        if (!validation.viewBox.every((value, index) => value === [0, 0, 360, 520][index])) {
          compatibilityWarning(appearance.compatibilityWarnings, `Character "${request.character}" rig part "${part}" does not use the standard 360x520 viewBox; using flat artwork.`);
          rigMode = 'flat';
          break;
        }
      }
    }
    const availableRigParts = rigParts;
    if (rigMode === 'flat') rigParts = {};
    if (request.appearance?.rig === 'required' && rigMode !== 'rigged') {
      const missing = (['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const)
        .filter((part) => !availableRigParts[part]);
      const reason = missing.length
        ? `missing layers: ${missing.join(', ')}`
        : appearance.compatibilityWarnings.join(' ') || 'the resolved appearance is flat';
      throw new Error(`Character "${request.character}" appearance "${request.appearance.role ?? 'default'}" requires a complete compatible rig; ${reason}.`);
    }
    const animations = request.animations.length > 0
      ? request.animations
      : request.animation === 'none'
        ? []
        : [{
            type: request.animation,
            start: 0,
            duration: ['fade-in', 'fade-out', 'slide-in-left', 'slide-in-right', 'slide-out-left', 'slide-out-right'].includes(request.animation)
              ? Math.min(context.sceneDurationInSeconds, 18 / (context.fps ?? 30))
              : context.sceneDurationInSeconds,
            direction: undefined,
            loop: true,
          }];
    const compatibilityWarnings = [...appearance.compatibilityWarnings];
    if (rigMode === 'flat' && animations.some((animation) => ['walk', 'run', 'wave', 'point'].includes(animation.type))) {
      compatibilityWarnings.push(`Character "${request.character}" uses flat artwork; limb articulation is unavailable and "${request.appearance?.role ?? 'default'}" will animate as a whole image.`);
    }
    return {
      characterId: definition.id,
      displayName: definition.name,
      angle,
      position: {x: request.x, y: request.y, scale: request.scale},
      appearance: {
        role: request.appearance?.role,
        outfit: request.appearance?.outfit ?? request.clothing,
        accessories: [...new Set([...(request.appearance?.accessories ?? []), ...request.accessories])],
      },
      expression,
      referenceImage: await this.registry.resolveVisual(definition.referenceImage, context.episodeDir),
      baseImage,
      expressionImage,
      outfitLayers,
      accessoryLayers,
      rigParts,
      rigPivots: definition.rig?.pivots ?? {},
      mouthAnchor: definition.mouthAnchor,
      mouthShapes,
      rigMode,
      animations,
      compatibilityWarnings,
      cacheKey: appearance.cacheKey,
    };
  }

  async listGeneratedAppearances(characterId?: string) {
    return this.appearances.listGenerated(characterId);
  }

  async invalidateAppearance(characterId: string, cacheKey: string): Promise<void> {
    await this.appearances.invalidate(characterId, cacheKey);
  }

  private async resolveAppearanceImage(reference: string, episodeDir: string): Promise<string> {
    if (!path.isAbsolute(reference)) {
      return this.registry.resolveVisual(reference, episodeDir);
    }
    const relative = path.relative(projectRoot, reference);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`Prepared character asset escapes the project root: "${reference}"`);
    }
    const sharedPath = relative.split(path.sep).join('/');
    if (!sharedPath.startsWith('assets/')) {
      throw new Error(`Prepared character asset is outside the shared asset library: "${reference}"`);
    }
    return this.registry.resolveVisual(`shared:${sharedPath.slice('assets/'.length)}`, episodeDir);
  }
}

function compatibilityWarning(warnings: string[], warning: string): void {
  if (!warnings.includes(warning)) warnings.push(warning);
}
