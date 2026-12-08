# Episode structure

Create episodes with `npm run video:new -- <EpisodeName>`. The generator makes:

```text
episodes/<EpisodeName>/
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

`episode.json` stores the episode ID/title, width, height, FPS, ordered scene paths, optional music and font references, optional narration script path, and output codec/CRF. Each scene JSON stores its duration, background, character actions, props, dialogue, camera movement, transition, and optional narration/sound effects. References beginning with `shared:` use root `assets/`; all other media paths are relative to the episode.

Run `npm run video:validate -- <EpisodeName>` to validate all listed scene files and their asset references. Use `--scene <scene-id>` with the preview and render commands to load and process only that scene.
