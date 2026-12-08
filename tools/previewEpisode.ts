import {writeFile, rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {loadEpisode} from '../engine/core/episode.js';
import {projectRoot} from '../engine/core/assets.js';
import {ensureEpisodeOutputDirectory} from '../engine/output/OutputPaths.js';
import {createEpisodePublicDirectory} from '../engine/output/OutputManager.js';

export async function previewEpisode(id: string, sceneId?: string): Promise<void> {
  const episode = await loadEpisode(id, sceneId);
  const outputDir = await ensureEpisodeOutputDirectory(episode.episodeDir);
  const propsPath = path.join(outputDir, `preview${sceneId ? `-${sceneId}` : ''}-props.json`);
  await writeFile(propsPath, `${JSON.stringify({episode}, null, 2)}\n`, 'utf8');
  const propsReference = path.relative(projectRoot, propsPath).split(path.sep).join('/');
  const publicDir = await createEpisodePublicDirectory(episode, outputDir, 'preview');
  const publicDirReference = path.relative(projectRoot, publicDir).split(path.sep).join('/');
  console.log(`Previewing ${sceneId ? `scene "${sceneId}" of ` : ''}"${id}". Close Remotion Studio to exit.`);
  try {
    await runProcess(process.execPath, [
      path.join(projectRoot, 'node_modules', '@remotion', 'cli', 'remotion-cli.js'),
      'studio',
      'engine/entry.tsx',
      `--props=${propsReference}`,
      `--public-dir=${publicDirReference}`,
    ], projectRoot);
  } finally {
    await rm(publicDir, {recursive: true, force: true});
  }
}

async function runProcess(executable: string, args: string[], cwd: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, {cwd, stdio: 'inherit'});
    let interrupted = false;
    const stopChild = () => {
      interrupted = true;
      child.kill();
    };
    const cleanup = () => process.removeListener('SIGINT', stopChild);
    process.once('SIGINT', stopChild);
    child.once('error', (error) => {
      cleanup();
      reject(error);
    });
    child.once('exit', (code) => {
      cleanup();
      if (code === 0 || interrupted) resolve();
      else reject(new Error(`${executable} exited with code ${code ?? 'unknown'}`));
    });
  });
}
