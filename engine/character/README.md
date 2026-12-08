# Character Middleware

The Character Middleware is the only application-facing API for preparing characters. Scene loading sends a typed character request to `CharacterService`; the service resolves the character definition and any role appearance before Remotion starts rendering. React components receive only prepared, local asset URLs and deterministic frame instructions. They never load JSON, contact providers, or write caches.

## Architecture

```text
Episode scene JSON
        |
        v
CharacterService.prepare / prepareMany
        |
        +-- CharacterRegistry: definition, asset and SVG validation
        +-- AppearanceManager: manual variants and generated cache
        +-- CharacterAssetGenerator: optional provider adapter
        +-- CharacterFactory: combines appearance, expression, position and actions
        |
        v
PreparedCharacter
        |
        +-- AnimationRegistry + frame calculator
        +-- CharacterRenderer (the existing Remotion scene path)
        |
        v
Remotion frame rendering
```

`engine/core/episode.ts` prepares each character while loading the requested episode and scene. AI generation is opt-in and happens only during this preparation phase. A regular preview or render can only use a manual variant or an already cached generated variant; it does not call an AI provider. The existing Remotion composition remains the only video renderer.

## Public API

Application code uses `CharacterService`, not the registry, appearance manager, provider, or renderer directly:

```ts
import {characterService} from './engine/character/CharacterService.js';
import {characterRequestSchema} from './engine/character/CharacterRequest.js';

const request = characterRequestSchema.parse({
  character: 'guide',
  appearance: {
    role: 'scientist',
    outfit: 'lab-coat',
    accessories: ['glasses', 'flask'],
  },
  expression: 'curious',
  animations: [
    {type: 'walk', start: 0, duration: 2, direction: 'right'},
    {type: 'talk', start: 2, duration: 4, loop: true},
  ],
});

const prepared = await characterService.prepare(request, {
  episodeDir: 'episodes/HelloWorld',
  sceneDurationInSeconds: 8,
});
```

The returned `PreparedCharacter` includes local asset URLs, expression and role layers, position, rig information, normalized animation instructions, and compatibility warnings. `prepareMany(requests, context)` is used by scene loading. `listCharacters()`, `validateCharacter(id)`, `listGeneratedAppearances(id?)`, and `invalidateAppearance(id, cacheKey)` expose shared operations through the same service.

To allow the middleware to prepare a missing appearance, pass the explicit policy through the same public service; application code still does not call the provider or cache directly:

```ts
const generatedPirate = await characterService.prepare({
  character: 'guide',
  appearance: {
    role: 'pirate-generated',
    outfit: 'pirate-clothes',
    accessories: ['pirate-hat', 'eye-patch'],
  },
}, {
  episodeDir: 'episodes/HelloWorld',
  sceneDurationInSeconds: 8,
}, {
  generationPolicy: 'generate-if-missing',
});
```

Set `OPENAI_API_KEY` in the process environment before this call. The `pirate-generated` role is intentionally distinct from the existing manual `pirate` variant, which the default policy reuses without contacting a provider.

## Character asset structure

The library is under `assets/characters/<id>/`:

```text
guide/
  character.json
  reference.svg
  front.svg
  neutral.svg
  happy.svg
  curious.svg
  teal-jacket.svg
  rig/
    head.svg
    torso.svg
    leftArm.svg
    rightArm.svg
    leftLeg.svg
    rightLeg.svg
  appearances/
    scientist/
      lab-coat.svg
      glasses.svg
      flask.svg
    pirate/
      pirate-clothes.svg
      pirate-hat.svg
      eye-patch.svg
  generated/
    appearances/<cache-key>/
      appearance.svg
      metadata.json
      head.svg                 # present when the provider returned layers
      ...
```

Definitions retain the original fields (`id`, `name`, `referenceImage`, defaults, `angles`, `expressions`, `clothing`, `voice`, `animations`). New `accessories`, `appearances`, `rig`, identity/style descriptions, `mouthAnchor`, and `mouthShapes` fields are optional, so older character JSON remains valid.

### Base and layer SVG requirements

- SVG files must have a complete `<svg>` root and a positive four-number `viewBox`. The runtime validates shared and generated SVG assets and rejects scripts, event handlers, and external resource references.
- Transparent overlays (expressions, outfits, accessories) should use the same viewBox and alignment as the base.
- To animate limbs, explicitly map all six transparent full-canvas layers: `head`, `torso`, `leftArm`, `rightArm`, `leftLeg`, and `rightLeg`. Every part uses the same viewBox and registration as the complete character.
- A `data-part` marker in an SVG is inspected for diagnostics only. A flat SVG is not automatically separated or rigged. An incomplete rig renders the whole-character image and reports the limitation.
- `mouthAnchor` locates the deterministic talking-mouth overlay in the character SVG's coordinate system. Adjust it for characters with different face layouts.
- Optional `mouthShapes` maps viseme/shape keys (such as `AA`, `O`, and `rest`) to transparent SVG overlays registered to the same full-canvas viewBox.

## Appearance selection, generation, validation, and cache

Manual variants are declared in `character.json`. The `guide` character has scientist and pirate variants. An episode selects one without modifying the character definition:

```json
{
  "character": "guide",
  "appearance": {
    "role": "scientist",
    "outfit": "lab-coat",
    "accessories": ["glasses", "flask"]
  },
  "expression": "curious",
  "animations": [{"type": "talk", "start": 0, "duration": 4, "loop": true}]
}
```

Swap `role` for `"pirate"`, `outfit` for `"pirate-clothes"`, and accessories for `["pirate-hat", "eye-patch"]` to use the other manual variant. Existing `clothing` remains supported and is treated as an outfit when `appearance.outfit` is not present.

To explicitly prepare or generate a missing role:

```powershell
npm run video:character-prepare -- guide --role scientist --outfit lab-coat --accessory glasses --accessory flask
npm run video:character-prepare -- guide --role astronaut --outfit silver-suit --accessory helmet --generate
```

Manual variants resolve first and are never overwritten by generated assets. Generated cache entries are reused when compatible. To generate a missing role, pass `--generate`; `--force` explicitly requests a new cache entry instead of reusing a match:

```powershell
npm run video:character-prepare -- guide --role astronaut --outfit silver-suit --generate --force
```

Preparation policy is available through the public service options as `generationPolicy: 'reuse' | 'generate-if-missing' | 'regenerate'`. The legacy `generateIfMissing` and `regenerate` booleans remain supported. Default `reuse` accepts a manual appearance or matching generated cache item and otherwise fails clearly. `generate-if-missing` only calls a configured provider when no compatible cache entry exists; `regenerate` always requests a fresh cache entry. These operations happen during preparation, never in React frame rendering.

Each generated cache entry is fingerprinted with character identity, source SVG hash, role, outfit, accessories, exact prompt, provider ID, model, and generation settings. A provider/model/settings change cannot silently reuse the incompatible result. Output is written beneath that character's `generated/appearances/`; original files are never replaced. Metadata is checked against its fingerprint and records provider/model, prompt, source character identity, settings, creation time, cache key, rig compatibility, and compatibility warnings. `npm run video:appearances -- guide` lists cache entries; `npm run video:appearance-invalidate -- guide <cache-key>` removes one entry so it can be prepared again.

### Provider contract and configuration

The built-in production adapter, `OpenAICharacterAssetProvider`, sends the base SVG, identity/style descriptions, role, outfit/accessories, and preservation prompt to the OpenAI Responses API. It requests strict structured JSON containing a complete SVG and either all six registered rig layers or `null`. It generates vector SVG text directly; no raster image is renamed to SVG and no raster vectorization is claimed. API errors, refusal, timeout, incomplete output, malformed JSON, and invalid schema are surfaced as errors.

Set credentials in the process environment, not source files or episode JSON:

```powershell
$env:OPENAI_API_KEY = "<set securely in your shell or secret manager>"
$env:OPENAI_CHARACTER_MODEL = "gpt-4.1-mini"
npm run video:character-prepare -- guide --role pirate-generated --outfit pirate-clothes --accessory pirate-hat --accessory eye-patch --generate
```

`OPENAI_API_KEY` is required only for generation. `OPENAI_CHARACTER_MODEL` defaults to `gpt-4.1-mini`; optional `OPENAI_CHARACTER_MAX_OUTPUT_TOKENS` (integer 1024–32000) and `OPENAI_CHARACTER_TIMEOUT_MS` (integer 5000–600000) control output size and timeout. If no key is present, manual/cached rendering still works and an attempted generation reports the missing credential clearly.

Custom providers remain replaceable without changing `CharacterService`. A module exporting a `CharacterAssetProvider` as default or `characterAssetProvider` can be selected with `CHARACTER_ASSET_PROVIDER_MODULE`; it takes precedence over the built-in provider. Each custom adapter declares a stable ID, model, relevant generation settings, and returns `{svg, layers?}`. Test providers are injected in automated tests; no success-shaped development mock is enabled in production.

The cache validates the complete SVG document, standard `0 0 360 520` viewBox, local fragment references, all rig-layer SVGs, and identity/fingerprint metadata. An invalid layer or viewBox mismatch is listed in warnings and omitted. A complete valid SVG with absent/incomplete layers remains usable as a flat appearance; metadata explicitly lists missing rig parts, and the renderer does not claim it is rigged. Compatible registration is guaranteed only by the shared full-canvas contract; the engine cannot prove that generated vector shapes align semantically.

## Animation engine

The registry in `animation/AnimationRegistry.ts` contains independently callable frame-based behaviors. `calculateAnimation.ts` maps the current Remotion frame, FPS, clip duration, rig compatibility, and timed instructions into offsets, scale, rotation, opacity, mouth motion, and per-part rotations. The `useCharacterAnimation` hook is the renderer adapter; it uses `useCurrentFrame()` and no browser timers.

Built-in types: `none`, `fade-in`, `fade-out`, `slide-in-left`, `slide-in-right`, `slide-out-left`, `slide-out-right`, `move`, `scale`, `rotate`, `idle`, `bob`, `wave`, `walk`, `run`, `talk`, `point`, and `think`.

Instructions use seconds for `start` and `duration`; `direction` is `left`, `right`, `up`, or `down`. `move` distance and `fromX`/`toX`/`fromY`/`toY` offsets are pixels. Scale and rotation use multipliers and degrees. `loop` selects repeating gait/gesture timing within the configured interval:

```json
{
  "animations": [
    {"type": "walk", "start": 0, "duration": 2.5, "direction": "right", "distance": 180, "loop": true},
    {"type": "wave", "start": 2.5, "duration": 5.5, "loop": true},
    {"type": "talk", "start": 2.5, "duration": 4, "loop": true}
  ]
}
```

When `animations` is omitted or empty, the legacy single `animation` property continues to work. Each registered behavior declares per-property `add`, `replace`, or `multiply` composition and a numeric priority. Evaluations sort by ascending priority then original instruction order, making replacements deterministic. Built-ins add offsets and limb rotations, replace explicit scale/rotation/opacity/mouth values, and use a low-priority multiplicative idle scale so an explicit scale instruction wins. Thus walk + move, walk + wave, and walk + talk compose without one behavior erasing unrelated properties. Non-looping walk/run stop limb motion at the end but hold the final offset; loops use local frame phase and are deterministic.

The registry rejects duplicate registration and errors on unknown behavior types. To add a behavior, define an `AnimationBehavior`, register it with property composition/priority, extend the `AnimationType` schema if needed, and add focused frame-calculation tests.

### Talking and lip-sync cues

The legacy `talk` behavior remains a deterministic mouth flap when no cue data is supplied. Optional `lipSync.cues` on a `talk` instruction accepts ordered timestamps relative to that talk instruction, shape/viseme keys, optional phoneme labels, and optional fallback mouth opening:

```json
{
  "type": "talk",
  "start": 2,
  "duration": 3,
  "loop": false,
  "lipSync": {
    "cues": [
      {"timeSeconds": 0, "shape": "rest"},
      {"timeSeconds": 0.12, "shape": "AA", "phoneme": "a"},
      {"timeSeconds": 0.28, "shape": "O", "phoneme": "o"},
      {"timeSeconds": 0.42, "shape": "rest"}
    ]
  }
}
```

The current audio time chooses the latest cue whose timestamp has passed. A matching `mouthShapes` asset is rendered when defined; otherwise the configured `mouthAnchor` ellipse is used. These cues must come from supplied audio alignment/phoneme/viseme data to represent lip sync. The engine does not derive phonemes from audio; absent cue data, the flap is only a visual talking fallback.

For flat artwork, locomotion and gestures move/rotate the complete image. Full limb motion is available only with all standardized rig layers. Animation never invokes AI.

## Adding a character or role

1. Create `assets/characters/<id>/` and add a reference SVG, default angle, and transparent expression SVGs.
2. Add a compatible `character.json` with the original required keys. Use `npm run video:character-validate -- <id>` to check all configured assets.
3. Optional: add all six rig SVGs and their `rig.parts` mappings; set `mouthAnchor` to the mouth location.
4. Add manual clothing/accessory SVGs to `clothing`/`accessories`, or group them under `appearances.<role>.outfits` and `.accessories`.
5. Reference the ID and role in an episode scene. Assets are shared; do not copy them into the episode.

## CLI and diagnostics

```powershell
npm run video:characters
npm run video:animations
npm run video:character-validate -- guide
npm run video:character-prepare -- guide --role scientist --outfit lab-coat --accessory glasses --accessory flask
npm run video:appearances -- guide
npm run video:appearance-invalidate -- guide <cache-key>
```

Episode validation and render commands also validate and prepare only characters used by the requested episode or selected scene. Missing character IDs, expressions, angles, outfits, accessories, invalid SVGs, and missing provider configuration produce explicit errors. Read the reported asset path or provider error, fix the shared definition/file or episode request, then rerun the same validation/preparation command.

## Troubleshooting

- **Character ID or definition missing:** check the folder name and matching `id` in `assets/characters/<id>/character.json`; list IDs with `npm run video:characters`.
- **Missing SVG or invalid SVG:** run `npm run video:character-validate -- <id>`, then verify the exact file reference, complete `<svg>` root, positive `viewBox`, and absence of scripts, event handlers, or external image/style links.
- **Unknown appearance, expression, outfit, or accessory:** ensure the scene key exists in that character's `character.json`; role-specific items belong under `appearances.<role>`.
- **Unknown animation:** use `npm run video:animations` and check the `type` spelling and request schema.
- **AI provider not configured:** ordinary manual/cached rendering does not need a provider. For generation, set `OPENAI_API_KEY` or configure `CHARACTER_ASSET_PROVIDER_MODULE`, then pass `--generate` to `video:character-prepare`.
- **Provider response or generated SVG rejected:** inspect the provider's HTTP/log output and return a real `{svg, layers?}` response. The complete SVG is required. Invalid layers are ignored with warnings and the valid complete SVG falls back to flat rendering; six valid, aligned SVG layers are required for articulation.
- **Appearance does not move limbs:** check that every rig part is mapped and uses a transparent SVG with the same `0 0 360 520` viewBox. Flat art is intentionally animated as a complete image instead.
- **Scene preview/render cannot load a prepared file:** run episode validation and confirm the generated cache is not manually removed while the render is in progress. Generation is preparation-time only; no network request is made per frame.

## Tests

Run `npm run build` and `npm test`. The character tests cover legacy request parsing, registry loading and asset validation, multiple manual appearances, provider/cache behavior, missing-provider failures, SVG validation, registry contents, deterministic walk/talk values, and scene-isolated episode loading without AI credentials.

## Current limitations

- The built-in OpenAI provider requires an API key and network access only during explicit appearance preparation; other vendors require a custom provider module.
- An unrigged image cannot provide articulated limbs; the fallback is whole-image motion plus a configurable talking-mouth overlay.
- Layered SVGs must use a consistent, complete viewBox and explicit part mappings. The middleware does not infer a skeleton, split arbitrary paths, or guarantee that generated layers align.
- Expression variations are separate transparent overlays selected per scene; the current scene format does not schedule mid-scene expression changes.
- Audio narration remains an episode/scene audio responsibility, not a character-generation concern.
