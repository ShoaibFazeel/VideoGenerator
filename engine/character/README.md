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

Definitions retain the original fields (`id`, `name`, `referenceImage`, defaults, `angles`, `expressions`, `clothing`, `voice`, `animations`). New `accessories`, `appearances`, `rig`, identity/style descriptions, and `mouthAnchor` fields are optional, so older character JSON remains valid.

### Base and layer SVG requirements

- SVG files must have a complete `<svg>` root and a positive four-number `viewBox`. The runtime validates shared and generated SVG assets and rejects scripts, event handlers, and external resource references.
- Transparent overlays (expressions, outfits, accessories) should use the same viewBox and alignment as the base.
- To animate limbs, explicitly map all six transparent full-canvas layers: `head`, `torso`, `leftArm`, `rightArm`, `leftLeg`, and `rightLeg`. Every part uses the same viewBox and registration as the complete character.
- A `data-part` marker in an SVG is inspected for diagnostics only. A flat SVG is not automatically separated or rigged. An incomplete rig renders the whole-character image and reports the limitation.
- `mouthAnchor` locates the deterministic talking-mouth overlay in the character SVG's coordinate system. Adjust it for characters with different face layouts.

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

Manual variants resolve without AI. Generation requires `--generate` and a configured provider. `--force` explicitly requests regeneration rather than reusing a matching generated cache entry:

```powershell
npm run video:character-prepare -- guide --role astronaut --outfit silver-suit --generate --force
```

Each generated cache entry is keyed by character identity/source art, role, outfit, accessories, prompt, provider, model, and generation settings. Output is written beneath that character's `generated/appearances/`; original files are never replaced. Metadata records the provider/model, prompt, source character and identity hash, settings, creation time, cache key, rig compatibility, and warnings. Generated SVGs are validated before they are stored or used. `npm run video:appearances -- guide` lists cache entries; `npm run video:appearance-invalidate -- guide <cache-key>` removes one entry so it can be prepared again.

### Provider contract and configuration

Providers implement `CharacterAssetProvider` from `engine/character/appearance/ai/CharacterAssetProvider.ts`; `CharacterAssetGenerator` loads and invokes the explicitly configured adapter. This working generic HTTP adapter expects the configured endpoint to accept the shown JSON request and return `{ "svg": "<complete SVG>", "layers": {} }`. A real provider module can translate that contract to any vendor without changing the engine:

```ts
import {z} from 'zod';
import type {CharacterAssetProvider} from '../../engine/character/appearance/ai/CharacterAssetProvider.js';

const rigPartNames = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;

const responseSchema = z.object({
  svg: z.string().min(1),
  layers: z.partialRecord(z.enum(rigPartNames), z.string()).optional(),
});

export const characterAssetProvider: CharacterAssetProvider = {
  id: 'configured-http-svg-provider',
  model: process.env.MY_SVG_PROVIDER_MODEL ?? 'configured',
  generationSettings: {style: process.env.MY_SVG_PROVIDER_STYLE ?? 'default'},
  async generateAppearance(request) {
    const endpoint = process.env.MY_SVG_PROVIDER_URL;
    if (!endpoint) throw new Error('MY_SVG_PROVIDER_URL is required');
    const token = process.env.MY_SVG_PROVIDER_TOKEN;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? {authorization: `Bearer ${token}`} : {}),
      },
      body: JSON.stringify(request),
    });
    if (!response.ok) throw new Error(`SVG provider returned HTTP ${response.status}`);
    const result = responseSchema.safeParse(await response.json());
    if (!result.success) throw new Error(`SVG provider returned an invalid response: ${result.error.message}`);
    return result.data;
  },
};
```

Save it as `tools/providers/my-character-provider.ts`, configure that module path and the plugin's own endpoint/token environment variables. The middleware does not prescribe an AI vendor or API-key name:

```powershell
$env:CHARACTER_ASSET_PROVIDER_MODULE = "tools/providers/my-character-provider.ts"
$env:MY_SVG_PROVIDER_URL = "https://your-provider.example/generate-svg"
$env:MY_SVG_PROVIDER_TOKEN = "<provided securely by your environment>"
npm run video:character-prepare -- guide --role astronaut --outfit silver-suit --generate
```

When using compiled JavaScript instead of the `tsx` CLI, set the environment variable to the compiled plugin module. No module means generation fails with an explicit configuration error. No provider is needed for existing assets or ordinary episode renders. Never place API keys in character JSON, scene JSON, or source code. The built-in test provider exists only in tests.

The provider receives the original SVG, identity and style notes, role, requested outfit/accessories, a preservation-oriented prompt, and generation settings. It can return a complete flat `svg` and optionally a `layers` map. Six valid layers produce a rigged appearance. Missing or partial layers use the valid complete SVG as a flat fallback and are reported in metadata; the system does not claim that a flat SVG is articulated.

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

When `animations` is omitted or empty, the legacy single `animation` property continues to work. Animations compose deterministically in instruction order; translations/rotations add, scale multiplies, opacity takes the minimum, and per-part rotations add. The registry rejects duplicate registration and errors on unknown behavior types. To add a behavior, define an `AnimationBehavior` in the registry, register its `AnimationType`, add/validate its request fields if needed, and add focused frame-calculation tests.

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
- **AI provider not configured:** ordinary manual/cached rendering does not need a provider. For generation, set `CHARACTER_ASSET_PROVIDER_MODULE`, set provider-specific environment variables, and pass `--generate` to `video:character-prepare`.
- **Provider response or generated SVG rejected:** inspect the provider's HTTP/log output and return a real `{svg, layers?}` response. The complete SVG is required. Invalid layers are ignored with warnings and the valid complete SVG falls back to flat rendering; six valid, aligned SVG layers are required for articulation.
- **Appearance does not move limbs:** check that every rig part is mapped and uses a transparent SVG with the same `0 0 360 520` viewBox. Flat art is intentionally animated as a complete image instead.
- **Scene preview/render cannot load a prepared file:** run episode validation and confirm the generated cache is not manually removed while the render is in progress. Generation is preparation-time only; no network request is made per frame.

## Tests

Run `npm run build` and `npm test`. The character tests cover legacy request parsing, registry loading and asset validation, multiple manual appearances, provider/cache behavior, missing-provider failures, SVG validation, registry contents, deterministic walk/talk values, and scene-isolated episode loading without AI credentials.

## Current limitations

- There is no built-in commercial AI provider. Applications must supply their own provider plugin.
- An unrigged image cannot provide articulated limbs; the fallback is whole-image motion plus a configurable talking-mouth overlay.
- Layered SVGs must use a consistent, complete viewBox and explicit part mappings. The middleware does not infer a skeleton, split arbitrary paths, or guarantee that generated layers align.
- Expression variations are separate transparent overlays selected per scene; the current scene format does not schedule mid-scene expression changes.
- Audio narration remains an episode/scene audio responsibility, not a character-generation concern.
