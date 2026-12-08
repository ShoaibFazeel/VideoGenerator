import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {projectRoot, resolveAsset} from './assets.js';
import {episodeSchema, sceneSchema, type EpisodeConfig, type SceneConfig} from './schema.js';
import {createTimeline, totalDurationInFrames, type TimelineItem} from '../timeline/timeline.js';
import {characterService as defaultCharacterService, type CharacterService} from '../character/CharacterService.js';
import type {CharacterPreparationOptions} from '../character/CharacterContext.js';
import type {PreparedCharacter} from '../character/CharacterContext.js';

export type PreparedSceneCharacter = SceneConfig['characters'][number] & {
  prepared: PreparedCharacter;
};
export type ResolvedCharacter = PreparedCharacter & {
  name: string;
  resolvedReferenceImage: string;
  resolvedAngles: Record<string, string>;
  resolvedExpressions: Record<string, string>;
  resolvedClothing: Record<string, string>;
};
export type ResolvedScene = Omit<SceneConfig, 'props' | 'soundEffects' | 'characters'> & {
  characters: PreparedSceneCharacter[];
  backgroundUrl: string;
  props: Array<SceneConfig['props'][number] & {url: string}>;
  soundEffects: Array<SceneConfig['soundEffects'][number] & {url: string}>;
  narrationAudioUrl?: string;
};

export type LoadedEpisode = {
  config: EpisodeConfig;
  episodeDir: string;
  scenes: ResolvedScene[];
  characters: Record<string, ResolvedCharacter>;
  musicUrl?: string;
  fontUrls: Record<string, string>;
  timeline: TimelineItem<ResolvedScene>[];
  selectedSceneId?: string;
  durationInFrames: number;
};

export type EpisodeLoadingOptions = {
  characterService?: CharacterService;
  characterPreparationOptions?: CharacterPreparationOptions;
};

export function getEpisodeDirectory(id: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error(`Invalid episode name "${id}". Use letters, numbers, underscores, and hyphens.`);
  }
  return path.join(projectRoot, 'episodes', id);
}

export async function readEpisodeConfig(episodeDir: string): Promise<EpisodeConfig> {
  const raw = await readJson(path.join(episodeDir, 'episode.json'), 'episode configuration');
  const parsed = episodeSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid episode configuration: ${parsed.error.message}`);
  }
  return parsed.data;
}

export async function loadEpisode(
  episodeId: string,
  selectedSceneId?: string,
  options: EpisodeLoadingOptions = {},
): Promise<LoadedEpisode> {
  const episodeDir = getEpisodeDirectory(episodeId);
  const service = options.characterService ?? defaultCharacterService;
  const config = await readEpisodeConfig(episodeDir);
  if (config.id !== episodeId) {
    throw new Error(`Episode folder "${episodeId}" contains configuration for "${config.id}"`);
  }

  const scenePaths = selectedSceneId
    ? [await findScenePath(episodeDir, config, selectedSceneId)]
    : config.scenes.map((scenePath) => resolveEpisodePath(episodeDir, scenePath));
  const scenes: ResolvedScene[] = [];
  for (const scenePath of scenePaths) {
    const raw = await readJson(scenePath, 'scene configuration');
    const parsed = sceneSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid scene at "${path.relative(episodeDir, scenePath)}": ${parsed.error.message}`);
    }
    if (selectedSceneId && parsed.data.id !== selectedSceneId) {
      throw new Error(`Scene file "${path.relative(episodeDir, scenePath)}" declares id "${parsed.data.id}", not "${selectedSceneId}"`);
    }
    scenes.push(await resolveScene(parsed.data, episodeDir, config.fps, service, options.characterPreparationOptions));
  }
  const sceneIds = scenes.map((scene) => scene.id);
  if (new Set(sceneIds).size !== sceneIds.length) {
    throw new Error(`Episode "${episodeId}" lists duplicate scene ids: ${sceneIds.join(', ')}`);
  }

  const characters: Record<string, ResolvedCharacter> = {};
  for (const scene of scenes) {
    for (const action of scene.characters) {
      if (characters[action.character]) continue;
      const prepared = action.prepared;
      const outfitName = action.appearance?.outfit ?? action.clothing;
      characters[action.character] = {
        ...prepared,
        name: prepared.displayName,
        resolvedReferenceImage: prepared.referenceImage,
        resolvedAngles: {[prepared.angle]: prepared.baseImage},
        resolvedExpressions: prepared.expressionImage ? {[prepared.expression]: prepared.expressionImage} : {},
        resolvedClothing: outfitName && prepared.outfitLayers[0] ? {[outfitName]: prepared.outfitLayers[0]} : {},
      };
    }
  }
  for (const scene of scenes) {
    if (scene.fontFamily && !config.fonts[scene.fontFamily]) {
      throw new Error(`Font "${scene.fontFamily}" is not declared in episode "${episodeId}"`);
    }
  }

  const musicUrl = config.music ? await resolveAsset(config.music, episodeDir) : undefined;
  const usedFonts = new Set(scenes.flatMap((scene) => scene.fontFamily ? [scene.fontFamily] : []));
  const fontUrls = Object.fromEntries(await Promise.all(
    [...usedFonts].map(async (name) => [name, await resolveAsset(config.fonts[name], episodeDir)] as const),
  ));
  const timeline = createTimeline(config, scenes);
  return {
    config,
    episodeDir,
    scenes,
    characters,
    musicUrl,
    fontUrls,
    timeline,
    selectedSceneId,
    durationInFrames: totalDurationInFrames(timeline),
  };
}

async function resolveScene(
  scene: SceneConfig,
  episodeDir: string,
  fps: number,
  service: CharacterService,
  characterPreparationOptions: CharacterPreparationOptions = {},
): Promise<ResolvedScene> {
  const [backgroundUrl, props, soundEffects, narrationAudioUrl, preparedCharacters] = await Promise.all([
    resolveAsset(scene.background, episodeDir),
    Promise.all(scene.props.map(async (prop) => ({
      ...prop,
      url: await resolveAsset(prop.asset, episodeDir),
    }))),
    Promise.all(scene.soundEffects.map(async (effect) => ({
      ...effect,
      url: await resolveAsset(effect.asset, episodeDir),
    }))),
    scene.narrationAudio ? resolveAsset(scene.narrationAudio, episodeDir) : undefined,
    service.prepareMany(scene.characters, {
      episodeDir,
      sceneDurationInSeconds: scene.durationInSeconds,
      fps,
    }, characterPreparationOptions),
  ]);
  for (const effect of soundEffects) {
    if (effect.startInSeconds >= scene.durationInSeconds) {
      throw new Error(`Sound effect "${effect.asset}" starts after scene "${scene.id}" ends`);
    }
  }
  return {
    ...scene,
    characters: scene.characters.map((action, index) => ({...action, prepared: preparedCharacters[index]})),
    backgroundUrl,
    props,
    soundEffects,
    narrationAudioUrl,
  };
}

export async function readJson(filePath: string, description: string): Promise<unknown> {
  let contents: string;
  try {
    contents = await readFile(filePath, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read ${description} at ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return JSON.parse(contents) as unknown;
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function findScenePath(episodeDir: string, config: EpisodeConfig, sceneId: string): Promise<string> {
  const candidates = config.scenes.map((scenePath) => resolveEpisodePath(episodeDir, scenePath));
  const matchingName = candidates.find((candidate) => {
    const base = path.basename(candidate, path.extname(candidate));
    return base === sceneId || base === `scene-${sceneId}`;
  });
  if (matchingName) {
    return matchingName;
  }
  for (const candidate of candidates) {
    const scene = sceneSchema.safeParse(await readJson(candidate, 'scene configuration'));
    if (scene.success && scene.data.id === sceneId) {
      return candidate;
    }
  }
  throw new Error(`Scene "${sceneId}" is not listed in episode "${config.id}". Available scene files: ${config.scenes.join(', ')}`);
}

export function resolveEpisodePath(episodeDir: string, relativePath: string): string {
  if (path.isAbsolute(relativePath)) {
    throw new Error(`Episode source path must be relative: "${relativePath}"`);
  }
  const absolute = path.resolve(episodeDir, relativePath);
  const relativeToEpisode = path.relative(episodeDir, absolute);
  if (relativeToEpisode.startsWith('..') || path.isAbsolute(relativeToEpisode)) {
    throw new Error(`Episode source path escapes its folder: "${relativePath}"`);
  }
  return absolute;
}

