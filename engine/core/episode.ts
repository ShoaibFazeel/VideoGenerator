import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {loadCharacter, projectRoot, resolveAsset} from './assets.js';
import {episodeSchema, sceneSchema, type EpisodeConfig, type SceneConfig} from './schema.js';
import {createTimeline, totalDurationInFrames, type TimelineItem} from '../timeline/timeline.js';

export type ResolvedCharacter = Awaited<ReturnType<typeof loadCharacter>>;
export type ResolvedScene = Omit<SceneConfig, 'props' | 'soundEffects'> & {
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

export async function loadEpisode(episodeId: string, selectedSceneId?: string): Promise<LoadedEpisode> {
  const episodeDir = getEpisodeDirectory(episodeId);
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
    scenes.push(await resolveScene(parsed.data, episodeDir));
  }
  const sceneIds = scenes.map((scene) => scene.id);
  if (new Set(sceneIds).size !== sceneIds.length) {
    throw new Error(`Episode "${episodeId}" lists duplicate scene ids: ${sceneIds.join(', ')}`);
  }

  const characters: Record<string, ResolvedCharacter> = {};
  const characterActions = new Map<string, SceneConfig['characters']>();
  for (const action of scenes.flatMap((scene) => scene.characters)) {
    const actions = characterActions.get(action.character) ?? [];
    actions.push(action);
    characterActions.set(action.character, actions);
  }
  for (const [id, actions] of characterActions) {
    characters[id] = await loadCharacter(id, episodeDir, actions);
  }
  for (const scene of scenes) {
    if (scene.fontFamily && !config.fonts[scene.fontFamily]) {
      throw new Error(`Font "${scene.fontFamily}" is not declared in episode "${episodeId}"`);
    }
    for (const action of scene.characters) {
      const character = characters[action.character];
      const expression = action.expression ?? character.defaultExpression;
      const angle = action.angle ?? character.defaultAngle;
      if (action.expression && !character.resolvedExpressions[expression]) {
        throw new Error(`Character "${action.character}" has no expression "${expression}" referenced by scene "${scene.id}"`);
      }
      if (action.angle && !character.resolvedAngles[angle]) {
        throw new Error(`Character "${action.character}" has no angle "${angle}" referenced by scene "${scene.id}"`);
      }
      if (action.clothing && !character.resolvedClothing[action.clothing]) {
        throw new Error(`Character "${action.character}" has no clothing variation "${action.clothing}" referenced by scene "${scene.id}"`);
      }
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

async function resolveScene(scene: SceneConfig, episodeDir: string): Promise<ResolvedScene> {
  const [backgroundUrl, props, soundEffects, narrationAudioUrl] = await Promise.all([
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
  ]);
  for (const effect of soundEffects) {
    if (effect.startInSeconds >= scene.durationInSeconds) {
      throw new Error(`Sound effect "${effect.asset}" starts after scene "${scene.id}" ends`);
    }
  }
  return {...scene, backgroundUrl, props, soundEffects, narrationAudioUrl};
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

async function findScenePath(episodeDir: string, config: EpisodeConfig, sceneId: string): Promise<string> {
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

function resolveEpisodePath(episodeDir: string, relativePath: string): string {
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

