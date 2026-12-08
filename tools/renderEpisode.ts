import {rm} from 'node:fs/promises';
import path from 'node:path';
import {bundle} from '@remotion/bundler';
import {renderMedia, selectComposition} from '@remotion/renderer';
import {loadEpisode} from '../engine/core/episode.js';
import {projectRoot} from '../engine/core/assets.js';
import {ensureEpisodeOutputDirectory, getOutputPath} from '../engine/output/OutputPaths.js';
import {createEpisodePublicDirectory} from '../engine/output/OutputManager.js';
import {validateMp4} from '../engine/output/OutputValidator.js';
import {writeRenderManifest} from '../engine/output/RenderManifest.js';

export async function renderEpisode(id: string, sceneId?: string): Promise<void> {
  const episode = await loadEpisode(id, sceneId);
  const outputDir = await ensureEpisodeOutputDirectory(episode.episodeDir);
  const outputPath = getOutputPath(episode.episodeDir, sceneId);
  const bundleDir = path.join(outputDir, '.remotion-bundle');
  const publicDir = await createEpisodePublicDirectory(episode, outputDir, 'render');
  try {
    console.log(`Bundling the engine for "${id}"...`);
    const serveUrl = await bundle({
      entryPoint: path.join(projectRoot, 'engine', 'entry.tsx'),
      publicDir,
      outDir: bundleDir,
    });
    const inputProps = {episode};
    const composition = await selectComposition({serveUrl, id: 'Episode', inputProps});
    console.log(`Rendering ${sceneId ? `scene "${sceneId}"` : 'complete episode'} (${composition.durationInFrames} frames at ${composition.fps} fps)...`);
    let lastReportedPercent = -1;
    await renderMedia({
      composition,
      serveUrl,
      codec: episode.config.output.codec,
      crf: episode.config.output.crf,
      outputLocation: outputPath,
      inputProps,
      onProgress: ({progress}) => {
        const percent = Math.floor(progress * 100);
        const milestone = Math.floor(percent / 10) * 10;
        if (milestone > lastReportedPercent) {
          lastReportedPercent = milestone;
          process.stdout.write(`\rRender progress: ${milestone}%`);
        }
      },
    });
    process.stdout.write('\n');
    await validateMp4(outputPath);
    await writeRenderManifest(outputDir, outputPath, episode, sceneId);
    console.log(`Rendered and verified MP4: ${path.relative(projectRoot, outputPath)}`);
  } finally {
    await rm(publicDir, {recursive: true, force: true});
  }
}
