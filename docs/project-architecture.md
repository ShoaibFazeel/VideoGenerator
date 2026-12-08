# Project architecture

The shared engine under `engine/` consumes validated episode and scene JSON; it has no episode-specific imports. `cli/` dispatches user commands to the utilities under `tools/`, which load only the requested episode and pass its settings and resolved assets to Remotion.

## Runtime flow

1. `engine/core/schema.ts` parses episode, scene, and character files.
2. `engine/core/episode.ts` loads the requested episode and scene files, resolves local and shared assets, checks character variants, and builds the timeline.
3. `engine/output/OutputManager.ts` copies only the resolved media into a short-lived public directory for the chosen episode.
4. The Remotion components under `engine/renderer/` render backgrounds, props, characters, dialogue, music, narration, camera movement, animation, and transitions.
5. `tools/renderEpisode.ts` writes the requested MP4 and a render manifest under that episode's `output/`.

The scene-specific path selects its scene from `episode.json` by its declared ID (or matching scene filename) and does not resolve other scenes' assets. Full-episode validation and rendering necessarily load every scene listed for that episode. No command scans or imports other episodes for a render.

## Asset paths

`shared:<path>` resolves beneath the project `assets/` directory. Any other media path resolves beneath the selected episode directory. Episode scene-file paths also remain within the episode. Absolute paths and paths that escape their root are rejected. The renderer never copies shared assets into episode source folders.

## Configuration and editing

`episode.json` is the authoritative source for dimensions, FPS, ordered scenes, fonts, music, and export quality. Each scene is a separate editable JSON file. The loader validates and normalizes configuration in memory; preview and render do not modify episode source files. AI can safely edit those source files without introducing a runtime AI dependency.
