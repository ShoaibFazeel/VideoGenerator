import {copyFile, mkdir, mkdtemp, rm} from 'node:fs/promises';
import path from 'node:path';
import type {LoadedEpisode} from '../core/episode.js';
import {projectRoot} from '../core/assets.js';

export async function createEpisodePublicDirectory(
  episode: LoadedEpisode,
  outputDir: string,
  purpose: 'preview' | 'render',
): Promise<string> {
  const publicDir = await mkdtemp(path.join(outputDir, `.${purpose}-public-`));
  const references = new Set<string>();
  const add = (reference?: string) => {
    if (reference) references.add(reference);
  };
  add(episode.musicUrl);
  Object.values(episode.fontUrls).forEach(add);
  for (const scene of episode.scenes) {
    add(scene.backgroundUrl);
    add(scene.narrationAudioUrl);
    for (const prop of scene.props) add(prop.url);
    for (const effect of scene.soundEffects) add(effect.url);
  }
  const preparedCharacters = [
    ...Object.values(episode.characters),
    ...episode.scenes.flatMap((scene) => scene.characters.map((action) => action.prepared)),
  ];
  for (const character of preparedCharacters) {
    add(character.referenceImage);
    add(character.baseImage);
    add(character.expressionImage);
    character.outfitLayers.forEach(add);
    character.accessoryLayers.forEach(add);
    Object.values(character.rigParts).forEach(add);
    Object.values(character.mouthShapes).forEach(add);
  }

  try {
    for (const reference of references) {
      const sourcePath = path.resolve(projectRoot, reference);
      const relativePath = path.relative(projectRoot, sourcePath);
      if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
        throw new Error(`Resolved asset escapes the project root: "${reference}"`);
      }
      const destinationPath = path.join(publicDir, relativePath);
      await mkdir(path.dirname(destinationPath), {recursive: true});
      await copyFile(sourcePath, destinationPath);
    }
  } catch (error) {
    await rm(publicDir, {recursive: true, force: true});
    throw error;
  }
  return publicDir;
}