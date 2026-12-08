# Output management

The CLI stores all generated media under the selected episode:

- `episode.mp4` is the full render.
- `<scene-id>.mp4` is an individual scene render.
- `episode.render.json` or `<scene-id>.render.json` records render settings, scene IDs, dimensions, FPS, and output filename.
- `preview-props.json` (or `preview-<scene-id>-props.json`) contains the effective preview input.
- `.remotion-bundle/` is Remotion's generated bundle cache.

Preview and render each copy only resolved media to a uniquely named temporary public directory inside the episode output folder, then remove that directory when the operation ends. Source episode JSON and shared assets are not modified. Re-rendering replaces the same named MP4 output.
