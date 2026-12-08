# Folder structure

- `engine/` contains reusable core loading/schema code, timeline, Remotion renderers, animation, camera, audio, transitions, and output helpers.
- `assets/` is the project-wide reusable library for characters, backgrounds, props, audio, music, and fonts.
- `episodes/` contains independent episode source trees; the initial project includes only `HelloWorld`.
- `tools/` provides episode creation, Remotion Studio preview, and MP4 render utilities used by the CLI.
- `cli/` provides the `npm run video:*` command entry point.
- `docs/` describes the implementation and editable JSON formats.
- `tests/` covers shared asset resolution, episode validation, and scene isolation.

Rendered media, preview props, and manifests stay under the selected episode's `output/` directory. They are generated artifacts, not engine source.
