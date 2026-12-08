# Rendering workflow

1. Validate source and assets: `npm run video:validate -- <EpisodeName>`.
2. Preview the episode or a scene in Remotion Studio: `npm run video:preview -- <EpisodeName> [--scene scene-001]`.
3. Render the episode or a scene: `npm run video:render -- <EpisodeName> [--scene scene-001]`.

Preview and render commands load only that episode and its referenced media. Scene-level commands load the selected scene where its filename/ID permits. Output MP4s and render manifests are written to `episodes/<EpisodeName>/output/`. The renderer verifies the MP4 container signature before reporting success.

The first render may download Remotion's Chromium headless shell. Browser, bundling, validation, and rendering errors are surfaced in the command output.
