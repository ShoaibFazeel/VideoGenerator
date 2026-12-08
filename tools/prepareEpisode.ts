import {readEpisodeConfig, getEpisodeDirectory, findScenePath, loadEpisode, readJson, resolveEpisodePath} from '../engine/core/episode.js';
import {resolveAsset} from '../engine/core/assets.js';
import {sceneSchema, type SceneConfig} from '../engine/core/schema.js';
import {characterService as defaultCharacterService, type CharacterService} from '../engine/character/CharacterService.js';

export type EpisodePreparationResult = {
  episodeId: string;
  sceneCount: number;
  characterCount: number;
  generatedCount: number;
  characters: Array<{
    sceneId: string;
    characterId: string;
    role?: string;
    rigMode: 'rigged' | 'flat';
    source: 'manual' | 'generated';
    warnings: string[];
  }>;
};

export type EpisodePreparationOptions = {
  generateMissing?: boolean;
  sceneId?: string;
  characterService?: CharacterService;
};

export async function prepareEpisode(
  episodeId: string,
  options: EpisodePreparationOptions = {},
): Promise<EpisodePreparationResult> {
  const episodeDir = getEpisodeDirectory(episodeId);
  const config = await readEpisodeConfig(episodeDir);
  if (config.id !== episodeId) {
    throw new Error(`Episode folder "${episodeId}" contains configuration for "${config.id}"`);
  }
  const scenePaths = options.sceneId
    ? [await findScenePath(episodeDir, config, options.sceneId)]
    : config.scenes.map((scenePath) => resolveEpisodePath(episodeDir, scenePath));
  const scenes: SceneConfig[] = [];
  const sceneErrors: string[] = [];
  for (const scenePath of scenePaths) {
    try {
      const raw = await readJson(scenePath, 'scene configuration');
      const parsed = sceneSchema.safeParse(raw);
      if (!parsed.success) {
        sceneErrors.push(`${scenePath}: ${parsed.error.message}`);
        continue;
      }
      if (options.sceneId && parsed.data.id !== options.sceneId) {
        sceneErrors.push(`Scene file "${scenePath}" declares id "${parsed.data.id}", not "${options.sceneId}"`);
        continue;
      }
      scenes.push(parsed.data);
    } catch (error) {
      sceneErrors.push(error instanceof Error ? error.message : String(error));
    }
  }
  const duplicateSceneIds = scenes
    .map((scene) => scene.id)
    .filter((id, index, ids) => ids.indexOf(id) !== index);
  if (duplicateSceneIds.length) {
    sceneErrors.push(`Episode "${episodeId}" lists duplicate scene ids: ${[...new Set(duplicateSceneIds)].join(', ')}`);
  }
  if (sceneErrors.length) {
    throw new Error(`Cannot prepare episode "${episodeId}" because scenes are invalid:\n${sceneErrors.map((error) => `  - ${error}`).join('\n')}`);
  }

  const service = options.characterService ?? defaultCharacterService;
  const generationPolicy = options.generateMissing ? 'generate-if-missing' : 'reuse';
  const preparedCharacters: EpisodePreparationResult['characters'] = [];
  const preparationErrors: string[] = [];
  for (const scene of scenes) {
    for (const request of scene.characters) {
      try {
        const prepared = await service.prepare(request, {
          episodeDir,
          sceneDurationInSeconds: scene.durationInSeconds,
          fps: config.fps,
        }, {generationPolicy});
        preparedCharacters.push({
          sceneId: scene.id,
          characterId: prepared.characterId,
          role: prepared.appearance.role,
          rigMode: prepared.rigMode,
          source: prepared.cacheKey ? 'generated' : 'manual',
          warnings: prepared.compatibilityWarnings,
        });
      } catch (error) {
        const role = request.appearance?.role ? ` / ${request.appearance.role}` : '';
        preparationErrors.push(
          `${scene.id}: ${request.character}${role}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
  if (preparationErrors.length) {
    const nextStep = options.generateMissing
      ? 'Check the provider configuration and generated-asset errors above.'
      : `Review the missing appearances, then run "npm run video:prepare -- ${episodeId}${options.sceneId ? ` --scene ${options.sceneId}` : ''} --generate" to generate them.`;
    throw new Error(`Episode "${episodeId}" has character appearances that are not ready:\n${preparationErrors.map((error) => `  - ${error}`).join('\n')}\n${nextStep}`);
  }

  const loaded = await loadEpisode(episodeId, options.sceneId, {
    characterService: service,
    characterPreparationOptions: {generationPolicy: 'reuse'},
  });
  if (config.narrationScript) await resolveAsset(config.narrationScript, episodeDir);

  return {
    episodeId,
    sceneCount: loaded.scenes.length,
    characterCount: preparedCharacters.length,
    generatedCount: preparedCharacters.filter((character) => character.source === 'generated').length,
    characters: preparedCharacters,
  };
}
