# ThinkVerse

ThinkVerse is a reusable, AI-friendly framework for building animated videos from editable JSON episode and scene files. It uses Remotion, React, TypeScript, and Node.js. The engine is shared by every episode; episode-specific content stays under `episodes/<EpisodeName>/`, while reusable art, audio, and fonts live under `assets/`.

AI is optional. The built-in appearance generator uses the OpenAI Responses API when explicitly asked to prepare a missing appearance; no AI request occurs during Remotion frame rendering. Manual appearances, cached results, scripts, scene JSON, character actions, and asset references remain ordinary editable files. The renderer never rewrites those source files.

## Technology

- Node.js 20 or later (tested with Node 22.20.0) and npm 10 or later
- Remotion 4.0.549, React 19.1.1, and TypeScript 5.8.3
- JSON episode and scene configuration, validated with Zod
- Remotion Studio for interactive previews and Remotion Renderer for H.264 MP4 exports

## Prerequisites and installation

Install Node.js, then run these commands from the project root:

```powershell
npm install
npm run build
npm test
npm run test:visual
```

The first render downloads Remotion's Chromium headless shell if it is not already cached. Allow network access for that first run. AI credentials are not required for manual or cached appearances and normal rendering.

`.env.example` documents the optional OpenAI settings. The project does not automatically load `.env` files; provide variables in your shell or secret manager. Keep `.env` local and never commit credentials.

## Project structure

```text
assets/
  audio/                         Shared sound effects and voice recordings
  backgrounds/                   Reusable SVG backgrounds
  characters/<id>/               Character definitions, art, rigs, manual/generated appearances
  fonts/                         Reusable font files
  music/                         Reusable music
  props/                         Reusable objects
cli/index.ts                     npm command dispatcher
docs/                            Architecture and format notes
engine/
  animation/                     Legacy animation hook adapter
  character/                     Character middleware, appearance/cache/provider, frame behaviors
  audio/                         Music, narration, and sound-effect tracks
  camera/                        Camera transform calculations
  core/                          Schemas, episode loading, and asset resolution
  output/                        Isolated render assets, output paths, MP4 checks, manifests
  renderer/                      Remotion composition and scene/character/background/prop components
  timeline/                      Frame-accurate scene timeline
  transitions/                   Fade and wipe overlays
  entry.tsx                      Remotion entry point
episodes/HelloWorld/
  episode.json                   Episode settings and ordered scene list
  script/                        Editable script/scene outline
  scenes/                        One JSON file per scene
  narration/                     Editable dialogue/narration text
  assets/                         Episode-specific media (the music bed in this episode)
  config/                         Reserved for episode-specific supporting configuration
  output/                         Generated previews, manifests, and MP4 files
tests/                            Framework isolation and validation tests
tools/                            Episode creation, preview, and render operations
```

Only `HelloWorld` is included initially. The `video:new` generator creates the same episode folder structure for future work.

## How the engine works

1. The CLI reads only the requested `episode.json`.
2. The episode loader validates its settings, resolves its scene list, and loads either the requested scene or the listed scenes for a complete episode.
3. Asset references beginning with `shared:` resolve under the root `assets/` library. Other references resolve inside that episode. Path traversal outside either root is rejected.
4. The loader prepares each requested character through the shared CharacterService, resolving only that scene's expressions, role layers, rig layers, and cached appearance assets.
5. Remotion renders the shared `EpisodeVideo` composition. Scene components render backgrounds, props, positioned characters, dialogue, narration, camera movement, animation, and transitions.
6. Preview and render operations copy only the resolved media for that episode into a temporary public directory. They do not bundle or load other episodes. Temporary preview media is removed when Studio closes; rendered MP4s and render manifests stay in that episode's `output/`.

The engine modules can be maintained independently. Episode-specific behavior belongs in JSON and media files, not in HelloWorld-specific renderer code.

## Shared asset management

Use the shared `assets/` library when an asset should be reusable:

- `assets/characters/<character-id>/character.json` describes consistent character identity, defaults, expressions, angles, clothing, voice metadata, and supported animation presets.
- `assets/backgrounds/` and `assets/props/` contain reusable visual assets.
- `assets/audio/` and `assets/music/` hold reusable sound effects, narration recordings, and music.
- `assets/fonts/` holds reusable font files.

Reference a shared asset in JSON as `shared:characters/guide/character.json`, `shared:backgrounds/gradient.svg`, or `shared:props/star.svg`. Episode-local media uses an episode-relative path such as `assets/hello-theme.wav`. Episodes reference shared assets; they do not copy them.

Run `npm run video:assets` to list registered characters and the shared library categories.

## Creating a character

1. Add original image files under `assets/characters/<id>/`. SVGs and transparent PNGs work well. Keep one recognizable design across the reference, expression, angle, and clothing art.
2. Add `assets/characters/<id>/character.json`, following this example:

```json
{
  "id": "guide",
  "name": "Pip the Guide",
  "referenceImage": "shared:characters/guide/reference.svg",
  "defaultExpression": "neutral",
  "defaultAngle": "front",
  "angles": {
    "front": "shared:characters/guide/front.svg"
  },
  "expressions": {
    "neutral": "shared:characters/guide/neutral.svg",
    "happy": "shared:characters/guide/happy.svg"
  },
  "clothing": {
    "teal-jacket": "shared:characters/guide/teal-jacket.svg"
  },
  "voice": {
    "description": "Bright, friendly, conversational",
    "language": "en"
  },
  "animations": ["none", "fade-in", "slide-in-left", "slide-in-right", "bob", "wave"]
}
```

3. Add a character action in a scene using `"character": "<id>"`. Set `x` and `y` as percentages of the frame, `scale` as a multiplier, and optionally set `expression`, `angle`, `clothing`, and `animation`.
4. Run `npm run video:assets` to confirm that the character appears in the shared library.

`referenceImage` is the fallback image. The renderer draws the requested angle as the character base, overlays the requested transparent expression art, and then applies an optional transparent clothing layer. This lets one character combine an expression with a different angle. Voice settings are descriptive metadata; actual recorded narration is supplied as an audio asset.

### Expressions, angles, clothing, and animation

Add transparent face/expression overlays and angle/base images to the `expressions`, `angles`, and `clothing` maps in `character.json`. Keep map keys stable because scene JSON refers to them. Optional `appearances` map roles to reusable outfits and accessories. The original single `animation` property remains supported; new scene files can sequence timed entries in `animations`.

### Character middleware and appearance variants

The application-facing API is `CharacterService`; episode code describes desired identity, appearance, expression, and actions while the middleware validates and prepares assets before rendering. Read the full [Character Middleware guide](engine/character/README.md) for asset conventions, provider integration, caching, limitations, and animation extension.

An episode can use the same character in different roles without changing its shared definition:

```json
{
  "character": "guide",
  "appearance": {"role": "scientist", "outfit": "lab-coat", "accessories": ["glasses", "flask"]},
  "expression": "curious",
  "animations": [
    {"type": "walk", "start": 0, "duration": 2, "direction": "right"},
    {"type": "move", "start": 0, "duration": 2, "direction": "right", "distance": 180},
    {"type": "talk", "start": 2, "duration": 4, "loop": true}
  ]
}
```

The `guide` character also demonstrates the manual `pirate` role. Both run without AI credentials. To validate a character or view the animation registry:

```powershell
npm run video:character-validate -- guide
npm run video:animations
```

### Preparing an episode before preview or render

Preparation is a separate, explicit stage. `video:prepare` reads the requested episode scenes, resolves manual appearances and compatible generated cache entries through `CharacterService`, reports each character as flat or rigged, and checks that the episode can load. By default it does not generate anything:

```powershell
npm run video:prepare -- HelloWorld
npm run video:prepare -- HelloWorld --scene scene-002
```

To opt in to provider generation for missing roles, add `--generate`:

```powershell
npm run video:prepare -- HelloWorld --generate
```

Only missing, non-manual appearances are sent to the configured provider. Existing manual presets (including HelloWorld's scientist and pirate), matching generated cache entries, and all ordinary previews/renders work without a key. `video:preview` and `video:render` also accept `--generate`; they run episode preparation first, before starting Remotion. Neither Remotion frame evaluation nor the renderer makes AI requests.

The stages have distinct purposes:

1. `video:prepare` checks and prepares character assets (optionally generating with `--generate`) and confirms the episode assets are loadable.
2. `video:preview` opens Remotion Studio for interactive playback.
3. `video:render` exports and verifies the MP4.

For example, `npm run video:render -- HelloWorld` uses only manual/cache assets; `npm run video:render -- HelloWorld --generate` prepares any missing appearances first, then renders.

If an AI appearance must be articulated, add `"rig": "required"` to its scene `appearance` request. Preparation asks the provider for six layers and fails with the missing layer names if it returns flat/incompatible output. The default keeps flat fallback available and reports it as flat; it never labels a flat SVG as rigged.

To explicitly prepare an existing manual appearance:

```powershell
npm run video:character-prepare -- guide --role scientist --outfit lab-coat --accessory glasses --accessory flask
```

AI generation is optional and is never called while Remotion renders frames. The built-in provider uses `OPENAI_API_KEY`; generation must still be explicitly requested with `--generate`. A custom provider module can replace it using `CHARACTER_ASSET_PROVIDER_MODULE`:

```powershell
$env:OPENAI_API_KEY = "<set securely in your shell or secret manager>"
$env:OPENAI_CHARACTER_MODEL = "gpt-4.1-mini"
npm run video:character-prepare -- guide --role astronaut --outfit silver-suit --accessory helmet --generate
npm run video:appearances -- guide
npm run video:appearance-invalidate -- guide <cache-key>
```

`OPENAI_CHARACTER_MODEL` defaults to `gpt-4.1-mini`; optional `OPENAI_CHARACTER_MAX_OUTPUT_TOKENS` (1024–32000) and `OPENAI_CHARACTER_TIMEOUT_MS` (5000–600000) control generation. The provider requests structured SVG text, not raster output. It requires a complete valid SVG and stores it under the character's `generated/appearances/`; six compatible full-canvas layers enable articulation, otherwise it explicitly records a flat-SVG fallback. Add `"rig": "required"` to the scene's appearance to require those six parts and reject flat output. Original character files are never overwritten. For any custom provider, the module reads its own vendor credentials from environment variables. No API key is required for the existing HelloWorld episode.

HelloWorld already has a hand-authored `pirate` appearance, so the middleware intentionally reuses it instead of replacing it. To create a separate AI-generated pirate variant and use it in HelloWorld:

```powershell
$env:OPENAI_API_KEY = "<set securely in your shell or secret manager>"
npm run video:character-prepare -- guide --role pirate-generated --outfit pirate-clothes --accessory pirate-hat --accessory eye-patch --generate
```

Then in `episodes/HelloWorld/scenes/scene-003.json`, change only the appearance role from `"pirate"` to `"pirate-generated"`. Keep the same outfit/accessories, validate, and render:

```powershell
npm run video:validate -- HelloWorld
npm run video:render -- HelloWorld
```

The generated entry is cached under the shared character assets; subsequent rendering reuses it and makes no provider request.

## Adding backgrounds and props

Put reusable files in `assets/backgrounds/` or `assets/props/`, then reference them from a scene with the `shared:` prefix. SVG is useful for crisp, resolution-independent artwork. Prop positions use percentages; `width`, `height`, and `rotation` control its appearance. Backgrounds fill the composition.

## Creating and editing an episode

Create a new independent episode with:

```powershell
npm run video:new -- MyEpisode
```

The command refuses to overwrite an existing episode. It creates `episodes/MyEpisode/` with `episode.json`, an editable script, three starter scenes, narration and asset folders, configuration and output folders. The starter scenes reference the shared `guide` character and gradient background. No engine code is copied into the episode.

Expected output:

```text
Created episode "MyEpisode" at episodes\MyEpisode.
Next: npm run video:validate -- MyEpisode
```

### Episode folder structure

```text
episodes/MyEpisode/
  episode.json
  script/script.md
  scenes/scene-001.json
  scenes/scene-002.json
  scenes/scene-003.json
  narration/voiceover.md
  assets/
  config/
  output/
```

`episode.json` is the authoritative source for title, description, resolution, FPS, ordered scene file paths, music, font aliases, narration script, and output codec/quality. `config/` is reserved for supporting episode configuration; render settings are deliberately kept in `episode.json` to avoid conflicting sources of truth. Scene order in the `scenes` array determines playback order.

### Writing scripts and configuring scenes

Edit `script/script.md` and `narration/voiceover.md` as needed, then edit each scene JSON file. A scene can contain:

- `durationInSeconds`, `background`, and an optional `transition` (`fade` or `wipe`)
- An optional `camera` with start/end scale and x/y movement
- `characters`: shared character IDs, position, scale, expression, angle, clothing, and animation
- `props`: shared or episode-local assets, position, size, and rotation
- `dialogue`: speaker and editable on-screen text
- Optional `narrationAudio` and timed `soundEffects` audio references
- Optional `fontFamily`, which selects a font alias declared in the episode's `fonts` map

Example:

```json
{
  "id": "scene-001",
  "title": "Opening",
  "durationInSeconds": 8,
  "background": "shared:backgrounds/gradient.svg",
  "transition": {"type": "fade", "durationInSeconds": 0.6},
  "camera": {"startScale": 1, "endScale": 1.08, "startX": 0, "endX": 0, "startY": 0, "endY": -8},
  "characters": [
    {"character": "guide", "x": 50, "y": 54, "scale": 0.8, "expression": "happy", "animation": "wave"}
  ],
  "props": [
    {"asset": "shared:props/star.svg", "x": 78, "y": 38, "width": 120, "height": 120, "rotation": 8}
  ],
  "dialogue": {"speaker": "Pip", "text": "Let's make a little story together."}
}
```

The Zod schemas report invalid values and unresolved assets during validation rather than silently substituting missing files.

### Narration, dialogue, music, sound effects, and fonts

Dialogue is editable text rendered on screen. For recorded speech, add a WAV/MP3 file inside the episode or shared `assets/audio/` library and set a scene's `narrationAudio` reference. Add a music file and set the episode's `music` reference; the music track loops and is mixed at a background level. Add `soundEffects` entries to a scene to place short sounds at specific times, with an optional volume from 0 to 1.

To register a font, add its file under `assets/fonts/` or the episode's `assets/`, declare a key-to-path entry under `fonts` in `episode.json`, then set that key as a scene's `fontFamily`. For example:

```json
{
  "fonts": {"StoryFont": "shared:fonts/story-font.woff2"}
}
```

All audio and font paths go through the same shared/local asset validation as images.

## Validate, preview, and render

Validate all scenes and referenced assets:

```powershell
npm run video:validate -- HelloWorld
```

Expected output:

```text
Episode "HelloWorld" is valid (5 scenes; all referenced shared and local assets resolve).
```

Preview the complete episode in Remotion Studio:

```powershell
npm run video:preview -- HelloWorld
```

Preview just one scene:

```powershell
npm run video:preview -- HelloWorld --scene scene-001
```

Studio reports a local URL (normally `http://localhost:3000`) and remains open for interactive playback:

```text
Previewing "HelloWorld". Close Remotion Studio to exit.
Server ready - Local: http://localhost:3000
```

Stop the preview with Ctrl+C in its terminal.

Render a complete episode:

```powershell
npm run video:render -- HelloWorld
```

Render an individual scene:

```powershell
npm run video:render -- HelloWorld --scene scene-001
```

Each successful render is checked for an MP4 `ftyp` header and gets a JSON manifest. HelloWorld's 40-second, 24-FPS episode renders 960 frames; its eight-second scenes render 192 frames. The full video is written to `episodes/HelloWorld/output/episode.mp4`; a scene render is written to `episodes/HelloWorld/output/scene-001.mp4`.

The CLI reports progress and the verified output path:

```text
Rendering complete episode (960 frames at 24 fps)...
Render progress: 100%
Rendered and verified MP4: episodes\HelloWorld\output\episode.mp4
```

Change a scene or episode JSON file and run the relevant command again. Existing source files are never replaced during preview or render. The generator also protects existing episode folders from overwrite.

## Reuse characters between episodes

Every episode references the same shared ID, such as `"character": "guide"`. Since the character's reference art, expression map, angles, clothing, and voice metadata live under `assets/characters/guide/`, updating or extending that library makes the asset available to all episodes without duplicating it.

## Resolution, FPS, and output quality

Set `width`, `height`, and `fps` in the requested episode's `episode.json`; those values drive the composition dimensions, timeline, preview, and export. The defaults are 1280×720 at 24 FPS. Set `output.codec` to `h264` or `h265` and `output.crf` from 0 (highest quality/largest file) through 51 (smallest/lower quality). Remotion's H.264 encoder is used by default.

## Troubleshooting

- **Episode or scene not found:** run `npm run video:list`; check the episode ID and that the scene file is listed in `episode.json`.
- **Missing asset:** use a `shared:` path relative to `assets/`, or a normal path relative to that episode. Run `npm run video:validate -- <EpisodeName>` to see the unresolved reference.
- **Invalid character expression/clothing:** verify the scene key exists in that character's `character.json`.
- **Missing character or appearance:** run `npm run video:characters` and `npm run video:character-validate -- <character-id>`; confirm the role, outfit, accessory, and expression keys are defined.
- **AI provider not configured:** rendering uses only manual or cached assets. To generate a missing role, set `OPENAI_API_KEY` and add `--generate`, or configure a provider module with `CHARACTER_ASSET_PROVIDER_MODULE`. Keep keys in a shell/secret manager, never in JSON or source files.
- **Generated appearance rejected or not articulated:** check the SVG validation error and provider response. A flat SVG stays flat; provide all six aligned `rig.parts` SVG layers to enable limb movement.
- **Preview fails to start:** check that port 3000 is available and use the exact `video:preview` command; the CLI starts Remotion Studio with the selected episode's media.
- **First render is slow or fails to start:** allow the initial Chromium download, then retry. Check Node.js is version 20 or newer and run `npm install` if dependencies are missing.
- **Render settings seem unchanged:** edit `episode.json`; `config/` is reserved and is not a second render-settings source.
- **MP4 validation fails:** check the original asset files and disk space, then rerun the render. The CLI reports bundling, browser, and render errors instead of claiming success.

## Command reference

| Command | Purpose |
| --- | --- |
| `npm install` | Install the pinned dependencies |
| `npm run build` | Type-check the TypeScript framework |
| `npm test` | Run framework, middleware, caching, animation, and scene-isolation tests |
| `npm run test:visual` | Render and inspect Remotion still frames for the HelloWorld base, scientist, and pirate scenes |
| `npm run video:new -- MyEpisode` | Create an editable episode scaffold |
| `npm run video:prepare -- HelloWorld` | Prepare manual/cache appearances and validate episode readiness without generation |
| `npm run video:prepare -- HelloWorld --generate` | Prepare the episode and generate missing appearances explicitly |
| `npm run video:prepare -- HelloWorld --scene scene-002` | Prepare one scene and its character dependencies |
| `npm run video:validate -- HelloWorld` | Validate the requested episode and all its scenes |
| `npm run video:list` | List episodes with an `episode.json` |
| `npm run video:assets` | List shared characters and asset-library categories |
| `npm run video:characters` | List registered character IDs |
| `npm run video:animations` | List registered animation behaviors |
| `npm run video:character-validate -- guide` | Validate a character definition and all its configured assets |
| `npm run video:character-prepare -- guide --role scientist --outfit lab-coat --accessory glasses` | Resolve/prepare a manual appearance |
| `npm run video:character-prepare -- guide --role astronaut --generate` | Explicitly generate a missing appearance using the configured provider |
| `npm run video:appearances -- guide` | List generated appearances and provider metadata |
| `npm run video:appearance-invalidate -- guide <cache-key>` | Remove one generated cache entry for regeneration |
| `npm run video:preview -- HelloWorld` | Open the complete episode in Remotion Studio |
| `npm run video:preview -- HelloWorld --scene scene-001` | Preview one scene |
| `npm run video:preview -- HelloWorld --generate` | Prepare missing appearances before previewing |
| `npm run video:render -- HelloWorld` | Render the episode MP4 |
| `npm run video:render -- HelloWorld --scene scene-001` | Render one scene MP4 |
| `npm run video:render -- HelloWorld --generate` | Prepare missing appearances before rendering |

For a future episode, substitute its ID in the same commands, for example `npm run video:validate -- MyEpisode`, `npm run video:preview -- MyEpisode`, and `npm run video:render -- MyEpisode`.

The generated `episodes/<EpisodeName>/output/` files are ignored by Git by default; source scenes, configs, and reusable assets remain trackable.
