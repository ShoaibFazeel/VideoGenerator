import assert from 'node:assert/strict';
import {test} from 'node:test';
import {getEpisodeDirectory, loadEpisode} from '../engine/core/episode.js';
import {validateEpisode} from '../tools/validateEpisode.js';

test('HelloWorld resolves its shared assets and validates all scenes', async () => {
  const result = await validateEpisode('HelloWorld');
  assert.deepEqual(result.errors, []);
  assert.equal(result.sceneCount, 5);

  const episode = await loadEpisode('HelloWorld');
  assert.equal(episode.durationInFrames, 40 * episode.config.fps);
  assert.equal(episode.scenes.length, 5);
  assert.equal(episode.characters.guide.name, 'Pip the Guide');
  assert.ok(episode.musicUrl?.endsWith('episodes/HelloWorld/assets/hello-theme.wav'));
});

test('scene loading includes only the requested scene and its dependencies', async () => {
  const scene = await loadEpisode('HelloWorld', 'scene-002');
  assert.deepEqual(scene.scenes.map(({id}) => id), ['scene-002']);
  assert.equal(scene.durationInFrames, 8 * scene.config.fps);
  assert.equal(Object.keys(scene.characters).length, 1);
  assert.deepEqual(Object.keys(scene.characters.guide.resolvedExpressions), ['curious']);
  assert.deepEqual(Object.keys(scene.characters.guide.resolvedClothing), ['lab-coat']);
  assert.equal(scene.scenes[0].characters[0].prepared.appearance.role, 'scientist');
  assert.ok(scene.scenes[0].props[0].url.endsWith('assets/props/star.svg'));
});

test('episode identifiers cannot escape the episodes directory', () => {
  assert.throws(() => getEpisodeDirectory('../HelloWorld'), /Invalid episode name/);
});
