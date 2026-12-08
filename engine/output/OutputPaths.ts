import {mkdir} from 'node:fs/promises';
import path from 'node:path';

export async function ensureEpisodeOutputDirectory(episodeDir: string): Promise<string> {
  const resolvedEpisodeDir = path.resolve(episodeDir);
  const outputDir = path.resolve(resolvedEpisodeDir, 'output');
  if (!outputDir.startsWith(`${resolvedEpisodeDir}${path.sep}`)) {
    throw new Error(`Output directory is outside episode folder: ${outputDir}`);
  }
  await mkdir(outputDir, {recursive: true});
  return outputDir;
}

export function getOutputPath(episodeDir: string, sceneId?: string): string {
  const fileName = sceneId ? `${sceneId}.mp4` : 'episode.mp4';
  return path.join(episodeDir, 'output', fileName);
}