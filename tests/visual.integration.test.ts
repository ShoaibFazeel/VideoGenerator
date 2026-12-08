import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition} from '@remotion/renderer';
import {projectRoot} from '../engine/core/assets.js';
import {loadEpisode} from '../engine/core/episode.js';
import {createEpisodePublicDirectory} from '../engine/output/OutputManager.js';

test('Remotion renders base, scientist, and pirate character frames with overlapping actions', async () => {
  const episode = await loadEpisode('HelloWorld');
  const base = episode.timeline[0]!;
  const scientist = episode.timeline[1]!;
  const pirate = episode.timeline[2]!;

  assert.equal(episode.scenes[0]?.characters[0]?.prepared.appearance.role, undefined);
  assert.equal(episode.scenes[1]?.characters[0]?.prepared.appearance.role, 'scientist');
  assert.equal(episode.scenes[1]?.characters[0]?.prepared.expression, 'curious');
  assert.equal(episode.scenes[2]?.characters[0]?.prepared.appearance.role, 'pirate');
  assert.equal(episode.scenes[2]?.characters[0]?.prepared.expression, 'happy');
  assert.equal(episode.scenes[2]?.characters[0]?.prepared.rigMode, 'rigged');
  assert.deepEqual(
    episode.scenes[2]?.characters[0]?.prepared.animations.slice(1).map(({type}) => type),
    ['move', 'wave', 'talk'],
  );

  const keepUnder = process.env.VISUAL_TEST_OUTPUT_DIR;
  const baseDirectory = keepUnder ?? os.tmpdir();
  await mkdir(baseDirectory, {recursive: true});
  const workDirectory = await mkdtemp(path.join(baseDirectory, 'thinkverse-remotion-visual-'));
  const publicDir = await createEpisodePublicDirectory(episode, workDirectory, 'render');
  try {
    const serveUrl = await bundle({
      entryPoint: path.join(projectRoot, 'engine', 'entry.tsx'),
      publicDir,
      outDir: path.join(workDirectory, 'bundle'),
    });
    const inputProps = {episode};
    const composition = await selectComposition({serveUrl, id: 'Episode', inputProps});
    const frames = [
      {label: 'base', frame: base.startFrame + 48},
      {label: 'scientist-walking', frame: scientist.startFrame + 24},
      {label: 'pirate', frame: pirate.startFrame + 120},
    ];
    const hashes: string[] = [];
    for (const {label, frame} of frames) {
      const output = path.join(workDirectory, `${label}.png`);
      await renderStill({composition, serveUrl, output, frame, inputProps, logLevel: 'error'});
      const png = await readFile(output);
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.ok(png.byteLength > 10_000, `${label} rendered frame should contain a full composition`);
      hashes.push(createHash('sha256').update(png).digest('hex'));
    }
    assert.equal(new Set(hashes).size, frames.length, 'base/scientist/pirate frames should show distinct rendered states');
    if (keepUnder) console.log(`Visual test PNG frames retained at ${workDirectory}`);
  } finally {
    await rm(publicDir, {recursive: true, force: true});
    if (!keepUnder) await rm(workDirectory, {recursive: true, force: true});
  }
});
