import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {LoadedEpisode} from '../core/episode.js';

export async function writeRenderManifest(
  outputDir: string,
  outputPath: string,
  episode: LoadedEpisode,
  sceneId?: string,
): Promise<void> {
  const manifestPath = path.join(outputDir, `${sceneId ?? 'episode'}.render.json`);
  const manifest = {
    episodeId: episode.config.id,
    title: episode.config.title,
    sceneId: sceneId ?? null,
    sceneIds: episode.scenes.map((scene) => scene.id),
    fps: episode.config.fps,
    width: episode.config.width,
    height: episode.config.height,
    durationInFrames: episode.durationInFrames,
    output: path.basename(outputPath),
    renderedAt: new Date().toISOString(),
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}