import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {projectRoot} from '../engine/core/assets.js';
import {loadEpisode} from '../engine/core/episode.js';
import {characterRequestSchema, type AnimationInstruction} from '../engine/character/CharacterRequest.js';
import {CharacterRegistry} from '../engine/character/CharacterRegistry.js';
import {CharacterFactory} from '../engine/character/CharacterFactory.js';
import {characterService} from '../engine/character/CharacterService.js';
import {AppearanceCache, createAppearanceFingerprints} from '../engine/character/appearance/AppearanceCache.js';
import {AppearanceManager} from '../engine/character/appearance/AppearanceManager.js';
import {CharacterAssetGenerator} from '../engine/character/appearance/ai/CharacterAssetGenerator.js';
import {OpenAICharacterAssetProvider} from '../engine/character/appearance/ai/OpenAICharacterAssetProvider.js';
import {validateSvg} from '../engine/character/appearance/validateSvg.js';
import type {CharacterAssetProvider} from '../engine/character/appearance/ai/CharacterAssetProvider.js';
import type {AppearanceGenerationRequest} from '../engine/character/appearance/ai/CharacterAssetProvider.js';
import {animationRegistry} from '../engine/character/animation/AnimationRegistry.js';
import {calculateCharacterAnimation} from '../engine/character/animation/calculateAnimation.js';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 520"><circle cx="180" cy="180" r="20" fill="#222222"/></svg>';
const context = {episodeDir: path.join(projectRoot, 'episodes', 'HelloWorld'), sceneDurationInSeconds: 8};

function testCacheMetadata(role: string) {
  const identityHash = 'a'.repeat(64);
  const sourceSvgHash = 'b'.repeat(64);
  const input = {
    characterId: 'guide',
    identityHash,
    sourceSvgHash,
    role,
    outfit: 'test-outfit',
    accessories: [] as string[],
    prompt: 'test prompt',
    providerId: 'test-provider',
    model: 'test-model',
    generationSettings: {},
  };
  const fingerprints = createAppearanceFingerprints(input);
  return {
    requestFingerprint: fingerprints.requestFingerprint,
    generationFingerprint: fingerprints.generationFingerprint,
    characterId: input.characterId,
    role: input.role,
    outfit: input.outfit,
    accessories: input.accessories,
    provider: input.providerId,
    model: input.model,
    prompt: input.prompt,
    sourceCharacter: input.characterId,
    sourceIdentityHash: fingerprints.sourceIdentityHash,
    identityHash,
    sourceSvgHash,
    generationSettings: input.generationSettings,
  };
}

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
    assert.match(first.compatibilityWarnings.join(' '), /head, torso, leftArm, rightArm, leftLeg, rightLeg/);
    const renderOnlyManager = new AppearanceManager(cache, new CharacterAssetGenerator(async () => {
      throw new Error('Provider must not be loaded when reusing cache');
    }));
    const reusedWithoutProvider = await renderOnlyManager.resolve(definition, request, sourceImage);
    assert.equal(reusedWithoutProvider.cacheKey, first.cacheKey);
    const [metadata] = await manager.listGenerated('guide');
    assert.deepEqual(metadata.generationSettings, {quality: 'high'});
    const regenerated = await manager.resolve(definition, request, sourceImage, {generationPolicy: 'regenerate', provider});
    assert.notEqual(regenerated.cacheKey, first.cacheKey);
    assert.equal(calls, 2);

    let changedProviderCalls = 0;
    const changedProvider: CharacterAssetProvider = {
      id: 'alternate-provider',
      model: 'test-model',
      async generateAppearance() {
        changedProviderCalls += 1;
        return {svg};
      },
    };
    const changedModel: CharacterAssetProvider = {
      id: 'alternate-provider',
      model: 'test-model-v2',
      generationSettings: {quality: 'high'},
      async generateAppearance() {
        changedProviderCalls += 1;
        return {svg};
      },
    };
    const changedSettings: CharacterAssetProvider = {
      id: 'alternate-provider',
      model: 'test-model-v2',
      generationSettings: {quality: 'draft'},
      async generateAppearance() {
        changedProviderCalls += 1;
        return {svg};
      },
    };
    const providerChange = await manager.resolve(definition, request, sourceImage, {generateIfMissing: true, provider: changedProvider});
    const modelChange = await manager.resolve(definition, request, sourceImage, {generateIfMissing: true, provider: changedModel});
    const settingsChange = await manager.resolve(definition, request, sourceImage, {generateIfMissing: true, provider: changedSettings});
    assert.equal(changedProviderCalls, 3);
    assert.notEqual(providerChange.cacheKey, first.cacheKey);
    assert.notEqual(modelChange.cacheKey, providerChange.cacheKey);
    assert.notEqual(settingsChange.cacheKey, modelChange.cacheKey);
    assert.equal((await manager.listGenerated('guide')).length, 5);
    await manager.invalidate('guide', first.cacheKey!);
    assert.equal((await manager.listGenerated('guide')).length, 4);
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

test('built-in OpenAI provider validates credentials and parses structured SVG output', async () => {
  const providerWithoutKey = new OpenAICharacterAssetProvider({apiKey: ''});
  await assert.rejects(providerWithoutKey.generateAppearance({
    characterId: 'guide',
    characterName: 'Pip',
    identityDescription: 'orange face',
    styleDescription: 'flat vector',
    role: 'astronaut',
    accessories: [],
    prompt: 'spacesuit',
    sourceSvg: svg,
  }), /OPENAI_API_KEY/);

  let requestBody: Record<string, unknown> | undefined;
  const provider = new OpenAICharacterAssetProvider({
    apiKey: 'test-key',
    model: 'test-model',
    fetchImpl: async (_input, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        output_text: JSON.stringify({svg, layers: null}),
      }), {status: 200});
    },
  });
  const generated = await provider.generateAppearance({
    characterId: 'guide',
    characterName: 'Pip',
    identityDescription: 'orange face',
    styleDescription: 'flat vector',
    role: 'astronaut',
    outfit: 'silver suit',
    accessories: ['helmet'],
    prompt: 'preserve identity',
    sourceSvg: svg,
  });
  assert.equal(generated.svg, svg);
  assert.equal(generated.layers, undefined);
  assert.equal(provider.model, 'test-model');
  assert.equal(requestBody?.model, 'test-model');
  assert.equal(requestBody?.max_output_tokens, 12000);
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
  assert.throws(() => validateSvg('<svg viewBox="0 0 360 520"><use href="#missing"/></svg>'), /references missing SVG ID "missing"/);
  assert.throws(() => validateSvg('<svg viewBox="0 0 360 520"><g></svg>'), /mismatched SVG element "svg"/);

  const root = await mkdtemp(path.join(os.tmpdir(), 'video-character-flat-'));
  try {
    const cache = new AppearanceCache(root);
    const result = await cache.write(testCacheMetadata('astronaut'), svg, {head: svg});
    assert.equal(result.metadata.rigMode, 'flat');
    assert.match(result.metadata.compatibilityWarnings.join(' '), /missing compatible rig parts: torso, leftArm, rightArm, leftLeg, rightLeg/);
    const rigged = await cache.write(testCacheMetadata('scientist'), svg, {
      head: svg,
      torso: svg,
      leftArm: svg,
      rightArm: svg,
      leftLeg: svg,
      rightLeg: svg,
    });
    assert.equal(rigged.metadata.rigMode, 'rigged');
    await assert.rejects(cache.write(testCacheMetadata('invalid'), '<svg viewBox="0 0 360 520"><script/></svg>'));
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
  assert.equal(walkAtStart.offsetX, 0);
  assert.equal(walkLater.offsetX, 0);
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

test('walk and run stop their gait at the configured end while holding final position', () => {
  for (const type of ['walk', 'run'] as const) {
    const instruction = [
      {type, start: 0, duration: 1, direction: 'right' as const, loop: false},
      {type: 'move' as const, start: 0, duration: 1, distance: 100, direction: 'right' as const, loop: false},
    ];
    const before = calculateCharacterAnimation({frame: 0, fps: 30, durationInFrames: 90, rigged: true}, instruction);
    const during = calculateCharacterAnimation({frame: 15, fps: 30, durationInFrames: 90, rigged: true}, instruction);
    const after = calculateCharacterAnimation({frame: 30, fps: 30, durationInFrames: 90, rigged: true}, instruction);
    assert.equal(before.offsetX, 0);
    assert.ok(during.offsetX > before.offsetX && during.offsetX < 100);
    assert.equal(after.offsetX, 100);
    assert.equal(after.offsetY, 0);
    assert.deepEqual(after.partRotations, {});
    assert.ok(Math.abs(during.partRotations.leftLeg ?? 0) > 0);
  }
});

test('animation composition supports walk with move, wave and talk, and replaces scale predictably', () => {
  const walk = {type: 'walk' as const, start: 0, duration: 1, distance: 100, direction: 'right' as const, loop: false};
  const move = {type: 'move' as const, start: 0, duration: 1, distance: 80, direction: 'right' as const, loop: false};
  const talk = {type: 'talk' as const, start: 0, duration: 1, loop: true};
  const wave = {type: 'wave' as const, start: 0, duration: 1, loop: true};
  const combined = calculateCharacterAnimation(
    {frame: 15, fps: 30, durationInFrames: 60, rigged: true},
    [walk, move, talk, wave],
  );
  const walkAndMove = calculateCharacterAnimation(
    {frame: 15, fps: 30, durationInFrames: 60, rigged: true},
    [walk, move],
  );
  const talkOnly = calculateCharacterAnimation(
    {frame: 15, fps: 30, durationInFrames: 60, rigged: true},
    [talk],
  );
  assert.equal(walkAndMove.offsetX, 40);
  assert.equal(combined.offsetX, walkAndMove.offsetX);
  assert.equal(combined.mouthOpen, talkOnly.mouthOpen);
  assert.notEqual(combined.partRotations.rightArm, undefined);

  const scaled = calculateCharacterAnimation(
    {frame: 15, fps: 30, durationInFrames: 60, rigged: true},
    [
      {type: 'scale', start: 0, duration: 1, fromScale: 1, toScale: 1.2, loop: false},
      {type: 'scale', start: 0, duration: 1, fromScale: 1, toScale: 1.4, loop: false},
    ],
  );
  assert.equal(scaled.scale, 1.2);
});

test('walk and run provide gait only; move independently controls travel', () => {
  for (const gaitType of ['walk', 'run'] as const) {
    const gait = {type: gaitType, start: 0, duration: 2, direction: 'right' as const, loop: true};
    const moving = {type: 'move' as const, start: 0, duration: 2, direction: 'right' as const, distance: 160, loop: false};
    const frameInput = {frame: 15, fps: 30, durationInFrames: 120, rigged: true};
    const inPlace = calculateCharacterAnimation(frameInput, [gait]);
    const travel = calculateCharacterAnimation(frameInput, [moving]);
    const walkingTravel = calculateCharacterAnimation(frameInput, [gait, moving]);
    const talk = calculateCharacterAnimation(frameInput, [{
      type: 'talk',
      start: 0,
      duration: 2,
      loop: true,
    }]);
    const gaitWithTalk = calculateCharacterAnimation(frameInput, [gait, {
      type: 'talk',
      start: 0,
      duration: 2,
      loop: true,
    }]);
    assert.equal(inPlace.offsetX, 0);
    assert.ok(Math.abs(inPlace.partRotations.leftLeg ?? 0) > 0);
    assert.equal(walkingTravel.offsetX, travel.offsetX);
    assert.notEqual(gaitWithTalk.mouthOpen, undefined);
    assert.equal(gaitWithTalk.mouthOpen, talk.mouthOpen);
    assert.equal(gaitWithTalk.partRotations.leftLeg, inPlace.partRotations.leftLeg);
  }
});

test('animation lifecycle is deterministic before, during, at completion, and across transitions', () => {
  const fadeIn = [{type: 'fade-in' as const, start: 2, duration: 1, loop: false}];
  const calculateAt = (frame: number, instructions: AnimationInstruction[]) => calculateCharacterAnimation(
    {frame, fps: 30, durationInFrames: 150, rigged: true},
    instructions,
  );
  assert.equal(calculateAt(59, fadeIn).opacity, 1);
  assert.equal(calculateAt(60, fadeIn).opacity, 0);
  assert.equal(calculateAt(75, fadeIn).opacity, 0.5);
  assert.ok(calculateAt(89, fadeIn).opacity > 0.99);
  assert.equal(calculateAt(90, fadeIn).opacity, 1);
  assert.equal(calculateAt(91, fadeIn).opacity, 1);

  const wave = [{type: 'wave' as const, start: 0, duration: 1, loop: false}];
  const loopingWave = [{type: 'wave' as const, start: 0, duration: 1, loop: true}];
  assert.equal(calculateAt(30, wave).partRotations.rightArm, undefined);
  assert.equal(calculateAt(30, loopingWave).partRotations.rightArm, undefined);
  assert.notEqual(calculateAt(7, loopingWave).partRotations.rightArm, 0);

  const transition = [
    {type: 'walk' as const, start: 0, duration: 1, loop: false},
    {type: 'run' as const, start: 1, duration: 1, loop: false},
    {type: 'move' as const, start: 0, duration: 2, direction: 'right' as const, distance: 120, loop: false},
  ];
  assert.ok(Math.abs(calculateAt(29, transition).partRotations.leftLeg ?? 0) > 0);
  assert.equal(calculateAt(30, transition).offsetX, 60);
  assert.equal(calculateAt(30, transition).partRotations.leftLeg, 0);
  assert.ok(Math.abs(calculateAt(37, transition).partRotations.leftLeg ?? 0) > 0);
  assert.equal(calculateAt(60, transition).offsetX, 120);
  assert.deepEqual(calculateAt(60, transition).partRotations, {});
});

test('talk supports supplied timestamped viseme cues and retains the flap fallback', () => {
  const cues = [{
    type: 'talk' as const,
    start: 1,
    duration: 1,
    loop: false,
    lipSync: {
      cues: [
        {timeSeconds: 0, shape: 'rest'},
        {timeSeconds: 0.2, shape: 'AA', phoneme: 'a'},
        {timeSeconds: 0.5, shape: 'rest'},
      ],
    },
  }];
  const openCue = calculateCharacterAnimation({frame: 36, fps: 30, durationInFrames: 90, rigged: true}, cues);
  const closedCue = calculateCharacterAnimation({frame: 46, fps: 30, durationInFrames: 90, rigged: true}, cues);
  assert.equal(openCue.mouthShape, 'AA');
  assert.equal(openCue.mouthOpen, 1);
  assert.equal(closedCue.mouthShape, 'rest');
  assert.equal(closedCue.mouthOpen, 0);
  assert.throws(() => characterRequestSchema.parse({
    character: 'guide',
    animations: [{
      type: 'talk',
      start: 0,
      duration: 1,
      lipSync: {cues: [{timeSeconds: 0.5, shape: 'AA'}, {timeSeconds: 0.1, shape: 'rest'}]},
    }],
  }), /ordered by nondecreasing audio timestamp/);
});

test('episode loading prepares only the selected scene and does not require AI credentials', async () => {
  const episode = await loadEpisode('HelloWorld', 'scene-002');
  assert.deepEqual(episode.scenes.map(({id}) => id), ['scene-002']);
  assert.equal(episode.scenes[0].characters[0].prepared.appearance.role, 'scientist');
  assert.equal(episode.scenes[0].characters[0].prepared.rigMode, 'rigged');
  assert.equal(episode.scenes.some((scene) => scene.characters.some((action) => action.prepared.appearance.role === 'pirate')), false);
});
