import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';
import {getEpisodeDirectory, loadEpisode} from '../engine/core/episode.js';
import {projectRoot} from '../engine/core/assets.js';
import {CharacterService} from '../engine/character/CharacterService.js';
import {CharacterFactory} from '../engine/character/CharacterFactory.js';
import {CharacterRegistry} from '../engine/character/CharacterRegistry.js';
import {AppearanceCache} from '../engine/character/appearance/AppearanceCache.js';
import {AppearanceManager} from '../engine/character/appearance/AppearanceManager.js';
import {CharacterAssetGenerator} from '../engine/character/appearance/ai/CharacterAssetGenerator.js';
import type {CharacterAssetProvider} from '../engine/character/appearance/ai/CharacterAssetProvider.js';
import {validateEpisode} from '../tools/validateEpisode.js';
import {prepareEpisode} from '../tools/prepareEpisode.js';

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

test('episode preparation is opt-in, generates through CharacterService, and confirms cached rigged assets', async () => {
  const episodeDir = await mkdtemp(path.join(projectRoot, 'episodes', 'PrepareTest-'));
  const characterAssetRoot = await mkdtemp(path.join(projectRoot, 'assets', 'characters', '.prepare-test-'));
  const episodeId = path.basename(episodeDir);
  let generationCalls = 0;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 520"><circle cx="180" cy="180" r="20" fill="#222222"/></svg>';
  const riggedLayers = {
    head: svg,
    torso: svg,
    leftArm: svg,
    rightArm: svg,
    leftLeg: svg,
    rightLeg: svg,
  };
  const provider: CharacterAssetProvider = {
    id: 'episode-preparation-test',
    model: 'mock-model',
    async generateAppearance() {
      generationCalls += 1;
      return {svg, layers: riggedLayers};
    },
  };
  const registry = new CharacterRegistry();
  const service = new CharacterService(
    new CharacterFactory(registry, new AppearanceManager(
      new AppearanceCache(characterAssetRoot),
      new CharacterAssetGenerator(async () => provider),
    )),
    registry,
  );
  try {
    await mkdir(path.join(episodeDir, 'scenes'), {recursive: true});
    await writeFile(path.join(episodeDir, 'episode.json'), JSON.stringify({
      id: episodeId,
      title: 'Preparation test',
      fps: 24,
      width: 640,
      height: 360,
      scenes: ['scenes/scene-001.json'],
    }), 'utf8');
    await writeFile(path.join(episodeDir, 'scenes', 'scene-001.json'), JSON.stringify({
      id: 'scene-001',
      title: 'Generated pirate',
      durationInSeconds: 4,
      background: 'shared:backgrounds/gradient.svg',
      characters: [{
        character: 'guide',
        appearance: {role: 'test-pirate', rig: 'required'},
        animations: [
          {type: 'walk', start: 0, duration: 2, loop: true},
          {type: 'move', start: 0, duration: 2, direction: 'right', distance: 80},
          {type: 'talk', start: 1, duration: 2, loop: true},
        ],
      }],
    }), 'utf8');

    await assert.rejects(
      prepareEpisode(episodeId, {characterService: service}),
      /appearances that are not ready[\s\S]*--generate/,
    );
    assert.equal(generationCalls, 0);

    const generated = await prepareEpisode(episodeId, {generateMissing: true, characterService: service});
    assert.equal(generated.sceneCount, 1);
    assert.equal(generated.characterCount, 1);
    assert.equal(generated.generatedCount, 1);
    assert.equal(generated.characters[0]?.rigMode, 'rigged');
    assert.equal(generated.characters[0]?.source, 'generated');
    assert.equal(generationCalls, 1);

    const reused = await prepareEpisode(episodeId, {characterService: service});
    assert.equal(reused.characters[0]?.rigMode, 'rigged');
    assert.equal(generationCalls, 1);
    const loaded = await loadEpisode(episodeId, undefined, {characterService: service});
    assert.equal(loaded.scenes[0]?.characters[0]?.prepared.rigMode, 'rigged');
  } finally {
    await rm(episodeDir, {recursive: true, force: true});
    await rm(characterAssetRoot, {recursive: true, force: true});
  }
});
