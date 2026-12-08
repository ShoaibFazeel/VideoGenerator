import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {projectRoot} from '../engine/core/assets.js';
import {loadEpisode} from '../engine/core/episode.js';
import {characterRequestSchema} from '../engine/character/CharacterRequest.js';
import {CharacterRegistry} from '../engine/character/CharacterRegistry.js';
import {CharacterFactory} from '../engine/character/CharacterFactory.js';
import {characterService} from '../engine/character/CharacterService.js';
import {AppearanceCache} from '../engine/character/appearance/AppearanceCache.js';
import {AppearanceManager} from '../engine/character/appearance/AppearanceManager.js';
import {CharacterAssetGenerator} from '../engine/character/appearance/ai/CharacterAssetGenerator.js';
import {validateSvg} from '../engine/character/appearance/validateSvg.js';
import type {CharacterAssetProvider} from '../engine/character/appearance/ai/CharacterAssetProvider.js';
import type {AppearanceGenerationRequest} from '../engine/character/appearance/ai/CharacterAssetProvider.js';
import {animationRegistry} from '../engine/character/animation/AnimationRegistry.js';
import {calculateCharacterAnimation} from '../engine/character/animation/calculateAnimation.js';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 520"><circle cx="180" cy="180" r="20" fill="#222222"/></svg>';
const context = {episodeDir: path.join(projectRoot, 'episodes', 'HelloWorld'), sceneDurationInSeconds: 8};

test('existing character requests remain backward compatible', () => {
  const parsed = characterRequestSchema.parse({character: 'guide', expression: 'curious', animation: 'wave'});
  assert.equal(parsed.character, 'guide');
  assert.equal(parsed.animation, 'wave');
  assert.deepEqual(parsed.animations, []);
  assert.equal(parsed.appearance, undefined);
});

test('registry loads the existing character and validates all configured assets', async () => {
  const registry = new CharacterRegistry();
  const result = await registry.validateAllAssets('guide');
  assert.equal(result.definition.name, 'Pip the Guide');
  assert.ok(result.assets.length >= 15);
  assert.deepEqual(result.warnings, []);
});

test('the public service prepares separate scientist and pirate appearances for one identity', async () => {
  const scientist = await characterService.prepare(characterRequestSchema.parse({
    character: 'guide',
    appearance: {role: 'scientist', outfit: 'lab-coat', accessories: ['glasses', 'flask']},
    expression: 'curious',
    animations: [{type: 'walk', start: 0, duration: 2, direction: 'right'}],
  }), context);
  const pirate = await characterService.prepare(characterRequestSchema.parse({
    character: 'guide',
    appearance: {role: 'pirate', outfit: 'pirate-clothes', accessories: ['pirate-hat', 'eye-patch']},
    expression: 'happy',
    animation: 'wave',
  }), context);
  assert.equal(scientist.characterId, pirate.characterId);
  assert.equal(scientist.appearance.role, 'scientist');
  assert.equal(pirate.appearance.role, 'pirate');
  assert.equal(scientist.rigMode, 'rigged');
  assert.equal(pirate.rigMode, 'rigged');
  assert.equal(scientist.expression, 'curious');
  assert.equal(pirate.expression, 'happy');
  assert.equal(scientist.animations[0].type, 'walk');
  assert.equal(pirate.animations[0].type, 'wave');
});

test('appearance generation uses a provider once, caches validated output, and supports invalidation', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'video-character-cache-'));
  try {
    const cache = new AppearanceCache(root);
    let calls = 0;
    const provider: CharacterAssetProvider = {
      id: 'test-provider',
      model: 'test-model',
      generationSettings: {quality: 'high'},
      async generateAppearance(_request: AppearanceGenerationRequest) {
        calls += 1;
        return {svg};
      },
    };
    const manager = new AppearanceManager(cache, new CharacterAssetGenerator(async () => provider));
    const registry = new CharacterRegistry();
    const definition = await registry.load('guide');
    const request = characterRequestSchema.parse({
      character: 'guide',
      appearance: {role: 'astronaut', outfit: 'silver-suit', accessories: ['helmet']},
    });
    const sourceImage = 'assets/characters/guide/front.svg';
    const [first, concurrent] = await Promise.all([
      manager.resolve(definition, request, sourceImage, {generateIfMissing: true, provider}),
      manager.resolve(definition, request, sourceImage, {generateIfMissing: true, provider}),
    ]);
    const second = await manager.resolve(definition, request, sourceImage, {generateIfMissing: true, provider});
    assert.equal(calls, 1);
    assert.equal(first.cacheKey, concurrent.cacheKey);
    assert.equal(first.cacheKey, second.cacheKey);
    assert.equal(first.rigMode, 'flat');
    assert.equal(first.compatibilityWarnings.length, 0);
    const [metadata] = await manager.listGenerated('guide');
    assert.deepEqual(metadata.generationSettings, {quality: 'high'});
    await manager.invalidate('guide', first.cacheKey!);
    assert.equal((await manager.listGenerated('guide')).length, 0);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('generation reports a missing provider instead of fabricating an appearance', async () => {
  const manager = new AppearanceManager(new AppearanceCache(), new CharacterAssetGenerator(async () => {
    throw new Error('No AI character asset provider is configured');
  }));
  const definition = await new CharacterRegistry().load('guide');
  const request = characterRequestSchema.parse({character: 'guide', appearance: {role: 'astronaut'}});
  await assert.rejects(
    manager.resolve(definition, request, 'assets/characters/guide/front.svg', {generateIfMissing: true}),
    /No AI character asset provider is configured/,
  );
});

test('generated assets are resolved from the shared cache for Remotion', async () => {
  const cacheRoot = await mkdtemp(path.join(projectRoot, 'assets', '.character-test-cache-'));
  try {
    const provider: CharacterAssetProvider = {
      id: 'test-provider',
      model: 'test-model',
      async generateAppearance() {
        return {svg};
      },
    };
    const manager = new AppearanceManager(
      new AppearanceCache(cacheRoot),
      new CharacterAssetGenerator(async () => provider),
    );
    const factory = new CharacterFactory(new CharacterRegistry(), manager);
    const prepared = await factory.prepare(characterRequestSchema.parse({
      character: 'guide',
      appearance: {role: 'test-generated'},
    }), context, {generateIfMissing: true, provider});
    assert.match(prepared.baseImage, /^assets\/\.character-test-cache-[^/]+\//);
    assert.equal(prepared.rigMode, 'flat');
  } finally {
    await rm(cacheRoot, {recursive: true, force: true});
  }
});

test('SVG assets are validated and incompatible partial rigs are reported as flat', async () => {
  assert.deepEqual(validateSvg(svg).viewBox, [0, 0, 360, 520]);
  assert.throws(() => validateSvg('<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>'), /disallowed/);

  const root = await mkdtemp(path.join(os.tmpdir(), 'video-character-flat-'));
  try {
    const cache = new AppearanceCache(root);
    const result = await cache.write({
      requestFingerprint: 'a'.repeat(64),
      characterId: 'guide',
      role: 'astronaut',
      accessories: [],
      provider: 'test-provider',
      model: 'test-model',
      prompt: 'test',
      sourceCharacter: 'guide',
      sourceIdentityHash: 'b'.repeat(64),
      generationSettings: {},
    }, svg, {head: svg});
    assert.equal(result.metadata.rigMode, 'flat');
    assert.match(result.metadata.compatibilityWarnings[0], /flat SVG/);
    const rigged = await cache.write({
      requestFingerprint: 'c'.repeat(64),
      characterId: 'guide',
      role: 'scientist',
      accessories: [],
      provider: 'test-provider',
      model: 'test-model',
      prompt: 'test',
      sourceCharacter: 'guide',
      sourceIdentityHash: 'd'.repeat(64),
      generationSettings: {},
    }, svg, {
      head: svg,
      torso: svg,
      leftArm: svg,
      rightArm: svg,
      leftLeg: svg,
      rightLeg: svg,
    });
    assert.equal(rigged.metadata.rigMode, 'rigged');
    await assert.rejects(cache.write({
      requestFingerprint: 'e'.repeat(64),
      characterId: 'guide',
      role: 'invalid',
      accessories: [],
      provider: 'test-provider',
      model: 'test-model',
      prompt: 'test',
      sourceCharacter: 'guide',
      sourceIdentityHash: 'f'.repeat(64),
      generationSettings: {},
    }, '<svg viewBox="0 0 360 520"><script/></svg>'));
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('animation registry exposes all built-in behaviors with deterministic frame results', () => {
  for (const behavior of ['none', 'fade-in', 'fade-out', 'slide-in-left', 'slide-in-right', 'slide-out-left', 'slide-out-right', 'move', 'scale', 'rotate', 'idle', 'bob', 'wave', 'walk', 'run', 'talk', 'point', 'think']) {
    assert.ok(animationRegistry.list().includes(behavior as never));
  }
  const walkAtStart = calculateCharacterAnimation(
    {frame: 0, fps: 30, durationInFrames: 240, rigged: true},
    [{type: 'walk', start: 0, duration: 4, direction: 'right', loop: true}],
  );
  const walkLater = calculateCharacterAnimation(
    {frame: 30, fps: 30, durationInFrames: 240, rigged: true},
    [{type: 'walk', start: 0, duration: 4, direction: 'right', loop: true}],
  );
  assert.notEqual(walkAtStart.offsetX, walkLater.offsetX);
  assert.notEqual(walkLater.partRotations.leftLeg, walkLater.partRotations.rightLeg);
  const talkFrameA = calculateCharacterAnimation(
    {frame: 5, fps: 30, durationInFrames: 240, rigged: true},
    [{type: 'talk', start: 0, duration: 4, loop: true}],
  );
  const talkFrameB = calculateCharacterAnimation(
    {frame: 10, fps: 30, durationInFrames: 240, rigged: true},
    [{type: 'talk', start: 0, duration: 4, loop: true}],
  );
  assert.notEqual(talkFrameA.mouthOpen, talkFrameB.mouthOpen);
});

test('episode loading prepares only the selected scene and does not require AI credentials', async () => {
  const episode = await loadEpisode('HelloWorld', 'scene-002');
  assert.deepEqual(episode.scenes.map(({id}) => id), ['scene-002']);
  assert.equal(episode.scenes[0].characters[0].prepared.appearance.role, 'scientist');
  assert.equal(episode.scenes[0].characters[0].prepared.rigMode, 'rigged');
  assert.equal(episode.scenes.some((scene) => scene.characters.some((action) => action.prepared.appearance.role === 'pirate')), false);
});
